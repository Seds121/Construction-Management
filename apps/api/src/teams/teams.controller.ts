import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  type Assignment,
  AssignmentInput,
  type CatalogItem,
  CatalogItemInput,
  ListQuery,
  type Team,
  TeamInput,
  type TeamLedger,
  UpdateTeamInput,
} from '@seds/contracts';
import { project, team, teamPayment, tradeCategory, type Tx, workAssignment, workMeasurement } from '@seds/db';
import { Decimal } from '@seds/domain';
import type { PermissionKey } from '@seds/permissions';
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse, pgCode } from '../common/errors';
import { assertInScope, holds, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { dimensionTotals, groupBalances, teamBalance } from '../finance/party-balances';
import { nextDocumentNumber } from '../finance/posting.service';

const NONE = '00000000-0000-0000-0000-000000000000';
/** Who may see team work and assignments on a project. */
export const TEAM_READ: PermissionKey[] = ['team_payment.create', 'team.manage', 'party.read_balance', 'dashboard.project'];

const TeamListQuery = ListQuery.extend({
  status: z.enum(['active', 'archived', 'all']).default('active'),
  categoryId: z.uuid().optional(),
  projectId: z.uuid().optional(),
});
const AssignmentQuery = z.object({ teamId: z.uuid().optional(), projectId: z.uuid().optional(), status: z.enum(['active', 'closed', 'all']).default('active') });
const UpdateAssignmentInput = z.object({
  status: z.enum(['active', 'closed']).optional(),
  scope: z.string().trim().max(500).nullable().optional(),
  estimatedQty: z.string().regex(/^\d{1,10}(\.\d{1,3})?$/).nullable().optional(),
});

/** Teams (subcontractors), trade categories and project assignments at agreed rates. */
@Controller()
export class TeamsController {
  constructor(private readonly db: TenantDb) {}

  // ---------------------------------------------------------------- trades

  @Tenant('teams', 'party.read_minimal')
  @Get('trade-categories')
  trades(@TenantCtx() t: TenantContext): Promise<CatalogItem[]> {
    return this.db.run(t, (tx) => tx.select({ id: tradeCategory.id, name: tradeCategory.name, defaultUnit: tradeCategory.defaultUnit, status: tradeCategory.status }).from(tradeCategory).where(eq(tradeCategory.companyId, t.companyId)).orderBy(asc(tradeCategory.name)));
  }

  @Tenant('teams', 'team.manage')
  @Post('trade-categories')
  createTrade(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(CatalogItemInput, body);
    return this.db.run(t, async (tx) => {
      try {
        const [row] = await tx.insert(tradeCategory).values({ companyId: t.companyId, name: input.name, defaultUnit: input.defaultUnit }).returning();
        await audit(tx, t, 'trade_category.create', 'trade_category', row!.id, null, input);
        return row;
      } catch (e) {
        if (pgCode(e).code === '23505') throw conflict('A trade with this name already exists');
        throw e;
      }
    });
  }

  @Tenant('teams', 'team.manage')
  @Patch('trade-categories/:id')
  updateTrade(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(CatalogItemInput.partial(), body);
    return this.db.run(t, async (tx) => {
      const [row] = await tx.update(tradeCategory).set(input).where(and(eq(tradeCategory.id, id), eq(tradeCategory.companyId, t.companyId))).returning();
      if (!row) throw notFound('Trade');
      await audit(tx, t, 'trade_category.update', 'trade_category', id, null, input);
      return row;
    });
  }

  // ---------------------------------------------------------------- teams

  private async teams(tx: Tx, t: TenantContext, where: SQL[], page?: { limit: number; offset: number }): Promise<Team[]> {
    const q = tx
      .select({ team, category: { id: tradeCategory.id, name: tradeCategory.name } })
      .from(team)
      .leftJoin(tradeCategory, eq(tradeCategory.id, team.categoryId))
      .where(and(eq(team.companyId, t.companyId), ...where))
      .orderBy(asc(team.name));
    const rows = page ? await q.limit(page.limit).offset(page.offset) : await q;
    const showBalance = holds(t, 'party.read_balance');
    const balances = showBalance && rows.length
      ? groupBalances(
          (await dimensionTotals(tx, t.companyId, 'team', { projectIds: projectScope(t, 'party.read_balance') })).filter((r) => rows.some((x) => x.team.id === r.partyId)),
          (r) => r.partyId,
          teamBalance,
        )
      : new Map();
    const zero = { workValue: '0.00', paid: '0.00', payable: '0.00', advance: '0.00', balance: '0.00' };
    return rows.map(({ team: tm, category }) => ({
      id: tm.id,
      code: tm.code,
      name: tm.name,
      category: category?.id ? category : null,
      leader: tm.leader,
      phone: tm.phone,
      address: tm.address,
      bankDetails: tm.bankDetails,
      status: tm.status,
      createdAt: tm.createdAt.toISOString(),
      balance: showBalance ? (balances.get(tm.id) ?? zero) : null,
    }));
  }

  @Tenant('teams', 'party.read_minimal')
  @Get('teams')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(TeamListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: SQL[] = [];
      if (q.status !== 'all') where.push(eq(team.status, q.status));
      if (q.categoryId) where.push(eq(team.categoryId, q.categoryId));
      if (q.projectId) where.push(inArray(team.id, tx.select({ id: workAssignment.teamId }).from(workAssignment).where(eq(workAssignment.projectId, q.projectId))));
      if (q.q) where.push(or(ilike(team.name, `%${q.q}%`), ilike(team.code, `%${q.q}%`), ilike(team.leader, `%${q.q}%`), ilike(team.phone, `%${q.q}%`))!);
      const [total] = await tx.select({ n: count() }).from(team).where(and(eq(team.companyId, t.companyId), ...where));
      const items = await this.teams(tx, t, where, { limit: q.limit, offset: (q.page - 1) * q.limit });
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('teams', 'party.read_minimal')
  @Get('teams/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const [row] = await this.teams(tx, t, [eq(team.id, id)]);
      if (!row) throw notFound('Team');
      return row;
    });
  }

  @Tenant('teams', 'team.manage')
  @Post('teams')
  create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(TeamInput, body);
    return this.db.run(t, async (tx) => {
      const code = await nextDocumentNumber(tx, t.companyId, 'team');
      const [row] = await tx.insert(team).values({ ...input, companyId: t.companyId, code, createdBy: t.userId }).returning({ id: team.id });
      await audit(tx, t, 'team.create', 'team', row!.id, null, { code, name: input.name });
      return (await this.teams(tx, t, [eq(team.id, row!.id)]))[0];
    });
  }

  @Tenant('teams', 'team.manage')
  @Patch('teams/:id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateTeamInput, body);
    return this.db.run(t, async (tx) => {
      const [before] = await tx.select().from(team).where(and(eq(team.id, id), eq(team.companyId, t.companyId)));
      if (!before) throw notFound('Team');
      await tx.update(team).set({ ...input, updatedAt: new Date() }).where(eq(team.id, id));
      await audit(tx, t, 'team.update', 'team', id, before, input);
      return (await this.teams(tx, t, [eq(team.id, id)]))[0];
    });
  }

  /** Consolidated team ledger: work value, payments and balance per project, and every entry. */
  @Tenant('teams', 'party.read_balance')
  @Get('teams/:id/ledger')
  ledger(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string): Promise<TeamLedger> {
    return this.db.run(t, async (tx) => {
      const [tm] = await tx.select({ id: team.id, code: team.code, name: team.name }).from(team).where(and(eq(team.id, id), eq(team.companyId, t.companyId)));
      if (!tm) throw notFound('Team');
      const scope = projectScope(t, 'party.read_balance');
      const rows = await dimensionTotals(tx, t.companyId, 'team', { partyId: id, projectIds: scope });
      const byProject = groupBalances(rows, (r) => r.projectId ?? '', teamBalance);
      const projectIds = [...byProject.keys()].filter(Boolean);
      const projects = projectIds.length
        ? await tx.select({ id: project.id, code: project.code, name: project.name }).from(project).where(inArray(project.id, projectIds)).orderBy(asc(project.code))
        : [];
      const scopeFilter = (col: typeof workAssignment.projectId | typeof teamPayment.projectId) => (scope === null ? undefined : inArray(col, scope.length ? scope : [NONE]));
      const work = await tx
        .select({ id: workMeasurement.id, date: workMeasurement.date, qty: workMeasurement.qty, amount: workMeasurement.amount, description: workMeasurement.description, status: workMeasurement.status, unit: workAssignment.unit, rate: workAssignment.rate, project: { id: project.id, code: project.code, name: project.name } })
        .from(workMeasurement)
        .innerJoin(workAssignment, eq(workAssignment.id, workMeasurement.assignmentId))
        .innerJoin(project, eq(project.id, workAssignment.projectId))
        .where(and(eq(workAssignment.teamId, id), scopeFilter(workAssignment.projectId)));
      const pays = await tx
        .select({ id: teamPayment.id, number: teamPayment.number, date: teamPayment.date, amount: teamPayment.amount, workReference: teamPayment.workReference, status: teamPayment.status, project: { id: project.id, code: project.code, name: project.name } })
        .from(teamPayment)
        .innerJoin(project, eq(project.id, teamPayment.projectId))
        .where(and(eq(teamPayment.teamId, id), scopeFilter(teamPayment.projectId)));
      const entries = [
        ...work.map((w) => ({
          date: w.date,
          kind: 'work' as const,
          id: w.id,
          reference: 'Work',
          project: w.project,
          description: w.description ?? (w.qty ? `${w.qty} ${w.unit} × ${w.rate}` : 'Fixed job'),
          workValue: w.amount,
          paid: '0.00',
          status: w.status,
        })),
        ...pays.map((p) => ({ date: p.date, kind: 'payment' as const, id: p.id, reference: p.number, project: p.project, description: p.workReference ?? 'Payment', workValue: '0.00', paid: p.amount, status: p.status })),
      ].sort((a, b) => a.date.localeCompare(b.date));
      return {
        team: tm,
        projects: projects.map((p) => ({ project: p, ...byProject.get(p.id)! })),
        total: teamBalance(rows),
        entries,
      };
    });
  }

  // ---------------------------------------------------------------- assignments

  async assignments(tx: Tx, t: TenantContext, where: (SQL | undefined)[]): Promise<Assignment[]> {
    const scope = projectScope(t, TEAM_READ);
    if (scope !== null) where.push(inArray(workAssignment.projectId, scope.length ? scope : [NONE]));
    const measured = tx
      .select({
        assignmentId: workMeasurement.assignmentId,
        qty: sql<string>`coalesce(sum(${workMeasurement.qty}), 0)::text`.as('qty'),
        value: sql<string>`coalesce(sum(${workMeasurement.amount}), 0)::text`.as('value'),
      })
      .from(workMeasurement)
      .where(and(eq(workMeasurement.companyId, t.companyId), eq(workMeasurement.status, 'posted')))
      .groupBy(workMeasurement.assignmentId)
      .as('measured');
    const rows = await tx
      .select({
        a: workAssignment,
        team: { id: team.id, code: team.code, name: team.name },
        project: { id: project.id, code: project.code, name: project.name },
        category: { id: tradeCategory.id, name: tradeCategory.name },
        qty: measured.qty,
        value: measured.value,
      })
      .from(workAssignment)
      .innerJoin(team, eq(team.id, workAssignment.teamId))
      .innerJoin(project, eq(project.id, workAssignment.projectId))
      .leftJoin(tradeCategory, eq(tradeCategory.id, workAssignment.categoryId))
      .leftJoin(measured, eq(measured.assignmentId, workAssignment.id))
      .where(and(eq(workAssignment.companyId, t.companyId), ...where))
      .orderBy(desc(workAssignment.createdAt));
    return rows.map((r) => ({
      id: r.a.id,
      team: r.team,
      project: r.project,
      category: r.category?.id ? r.category : null,
      unit: r.a.unit,
      rate: r.a.rate,
      estimatedQty: r.a.estimatedQty,
      scope: r.a.scope,
      status: r.a.status,
      measuredQty: new Decimal(r.qty ?? 0).toFixed(3),
      workValue: new Decimal(r.value ?? 0).toFixed(2),
      createdAt: r.a.createdAt.toISOString(),
    }));
  }

  @Tenant('teams', TEAM_READ)
  @Get('assignments')
  listAssignments(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(AssignmentQuery, query);
    return this.db.run(t, (tx) =>
      this.assignments(tx, t, [
        q.teamId ? eq(workAssignment.teamId, q.teamId) : undefined,
        q.projectId ? eq(workAssignment.projectId, q.projectId) : undefined,
        q.status !== 'all' ? eq(workAssignment.status, q.status) : undefined,
      ]),
    );
  }

  /** Assigns a team to a project at an agreed rate. A new rate is a new assignment, so past work keeps its rate. */
  @Tenant('teams', 'team.manage')
  @Post('assignments')
  assign(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(AssignmentInput, body);
    return this.db.run(t, async (tx) => {
      const [tm] = await tx.select({ id: team.id, status: team.status }).from(team).where(and(eq(team.id, input.teamId), eq(team.companyId, t.companyId)));
      if (!tm) throw notFound('Team');
      if (tm.status !== 'active') throw conflict('This team is archived');
      const [p] = await tx.select({ id: project.id }).from(project).where(and(eq(project.id, input.projectId), eq(project.companyId, t.companyId)));
      if (!p) throw notFound('Project');
      if (input.categoryId) {
        const [c] = await tx.select({ id: tradeCategory.id }).from(tradeCategory).where(and(eq(tradeCategory.id, input.categoryId), eq(tradeCategory.companyId, t.companyId)));
        if (!c) throw new AppError(400, 'validation_failed', 'Unknown trade', { categoryId: ['Unknown trade'] });
      }
      const [row] = await tx
        .insert(workAssignment)
        .values({
          companyId: t.companyId,
          teamId: input.teamId,
          projectId: input.projectId,
          categoryId: input.categoryId ?? null,
          unit: input.unit,
          rate: input.unit === 'fixed' ? null : input.rate!,
          estimatedQty: input.estimatedQty ?? null,
          scope: input.scope ?? null,
          createdBy: t.userId,
        })
        .returning({ id: workAssignment.id });
      await audit(tx, t, 'assignment.create', 'work_assignment', row!.id, null, input);
      return (await this.assignments(tx, t, [eq(workAssignment.id, row!.id)]))[0];
    });
  }

  /** Close an assignment or edit its scope. The rate and unit never change after work exists. */
  @Tenant('teams', 'team.manage')
  @Patch('assignments/:id')
  updateAssignment(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateAssignmentInput, body);
    return this.db.run(t, async (tx) => {
      const [before] = await tx.select().from(workAssignment).where(and(eq(workAssignment.id, id), eq(workAssignment.companyId, t.companyId)));
      if (!before) throw notFound('Assignment');
      await tx.update(workAssignment).set(input).where(eq(workAssignment.id, id));
      await audit(tx, t, 'assignment.update', 'work_assignment', id, before, input);
      const [a] = await this.assignments(tx, t, [eq(workAssignment.id, id)]);
      if (!a) throw notFound('Assignment');
      return a;
    });
  }
}

/** Loads an assignment with its team and project, checking scope for a permission. */
export async function loadAssignment(tx: Tx, t: TenantContext, id: string, keys: PermissionKey | PermissionKey[]) {
  const [a] = await tx
    .select({ a: workAssignment, teamStatus: team.status, teamName: team.name, projectName: project.name, projectCode: project.code })
    .from(workAssignment)
    .innerJoin(team, eq(team.id, workAssignment.teamId))
    .innerJoin(project, eq(project.id, workAssignment.projectId))
    .where(and(eq(workAssignment.id, id), eq(workAssignment.companyId, t.companyId)));
  if (!a) throw notFound('Assignment');
  assertInScope(t, keys, a.a.projectId, 'Assignment');
  return a;
}
