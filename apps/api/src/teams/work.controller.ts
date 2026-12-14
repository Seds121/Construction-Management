import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { IDEMPOTENCY_HEADER, ListQuery, type Measurement, MeasurementInput, ReverseEntryInput, type TeamPayment, TeamPaymentInput } from '@seds/contracts';
import { appUser, journalLine, ledgerAccount, moneyAccount, project, team, teamPayment, type Tx, workAssignment, workMeasurement } from '@seds/db';
import { Decimal, money } from '@seds/domain';
import { and, count, desc, eq, gte, ilike, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { assertAttachmentUsable, attachmentView } from '../attachments/attachments';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { assertInScope, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { resolveMoneyAccount } from '../finance/money-account';
import { dimensionTotals, lockParty, normalizeParty, teamBalance } from '../finance/party-balances';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey } from '../finance/reverse-hooks';
import { reverseRecord } from '../finance/reverse-record';
import { ProjectsService } from '../sales/projects.service';
import { StorageService } from '../storage/storage.service';
import { loadAssignment, TEAM_READ } from './teams.controller';

const NONE = '00000000-0000-0000-0000-000000000000';
const WorkQuery = z.object({ assignmentId: z.uuid().optional(), teamId: z.uuid().optional(), projectId: z.uuid().optional() });
const PaymentQuery = ListQuery.extend({ teamId: z.uuid().optional(), projectId: z.uuid().optional(), from: z.iso.date().optional(), to: z.iso.date().optional() });

ON_REVERSE.work_measurement = async (tx, entryId, reversalId, ctx) => {
  const [m] = await tx
    .update(workMeasurement)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(workMeasurement.journalEntryId, entryId))
    .returning({ assignmentId: workMeasurement.assignmentId });
  if (!m) return;
  const [a] = await tx.select({ teamId: workAssignment.teamId, projectId: workAssignment.projectId }).from(workAssignment).where(eq(workAssignment.id, m.assignmentId));
  await normalizeParty(tx, ctx, 'team', a!.teamId, a!.projectId);
  await tx.update(project).set({ lastActivityAt: new Date() }).where(eq(project.id, a!.projectId));
};

ON_REVERSE.team_payment = async (tx, entryId, reversalId, ctx) => {
  const [p] = await tx
    .update(teamPayment)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(teamPayment.journalEntryId, entryId))
    .returning({ teamId: teamPayment.teamId, projectId: teamPayment.projectId });
  if (!p) return;
  await normalizeParty(tx, ctx, 'team', p.teamId, p.projectId);
  await tx.update(project).set({ lastActivityAt: new Date() }).where(eq(project.id, p.projectId));
};

/** Sum of one ledger account's credits in an entry (e.g. the advance applied by a work entry). */
async function creditIn(tx: Tx, entryId: string, systemKey: string) {
  const [r] = await tx
    .select({ v: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text` })
    .from(journalLine)
    .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
    .where(and(eq(journalLine.entryId, entryId), eq(ledgerAccount.systemKey, systemKey)));
  return new Decimal(r?.v ?? 0).toFixed(2);
}

/**
 * Team work and payments. Work posts project team cost against team payable and
 * applies any advance already paid; payments settle payable first and hold any
 * excess as an advance, so an advance is never counted as a second cost.
 */
@Controller()
export class WorkController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly projects: ProjectsService,
    private readonly storage: StorageService,
    private readonly documents: DocumentsService,
  ) {}

  private async measurements(tx: Tx, t: TenantContext, where: (SQL | undefined)[]): Promise<Measurement[]> {
    const scope = projectScope(t, TEAM_READ);
    if (scope !== null) where.push(inArray(workAssignment.projectId, scope.length ? scope : [NONE]));
    const rows = await tx
      .select({
        m: workMeasurement,
        a: { unit: workAssignment.unit, rate: workAssignment.rate },
        team: { id: team.id, code: team.code, name: team.name },
        project: { id: project.id, code: project.code, name: project.name },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(workMeasurement)
      .innerJoin(workAssignment, eq(workAssignment.id, workMeasurement.assignmentId))
      .innerJoin(team, eq(team.id, workAssignment.teamId))
      .innerJoin(project, eq(project.id, workAssignment.projectId))
      .leftJoin(appUser, eq(appUser.id, workMeasurement.enteredBy))
      .where(and(eq(workMeasurement.companyId, t.companyId), ...where))
      .orderBy(desc(workMeasurement.date), desc(workMeasurement.createdAt))
      .limit(500);
    return Promise.all(
      rows.map(async (r) => ({
        id: r.m.id,
        assignmentId: r.m.assignmentId,
        team: r.team,
        project: r.project,
        date: r.m.date,
        unit: r.a.unit,
        qty: r.m.qty,
        rate: r.a.rate,
        amount: r.m.amount,
        advanceApplied: await creditIn(tx, r.m.journalEntryId, 'team_advances'),
        description: r.m.description,
        status: r.m.status,
        journalEntryId: r.m.journalEntryId,
        reversalEntryId: r.m.reversalEntryId,
        enteredBy: r.user?.id ? r.user : { id: r.m.enteredBy, name: 'Former user' },
        createdAt: r.m.createdAt.toISOString(),
      })),
    );
  }

  @Tenant('teams', TEAM_READ)
  @Get('work-measurements')
  listWork(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(WorkQuery, query);
    return this.db.run(t, (tx) =>
      this.measurements(tx, t, [
        q.assignmentId ? eq(workMeasurement.assignmentId, q.assignmentId) : undefined,
        q.teamId ? eq(workAssignment.teamId, q.teamId) : undefined,
        q.projectId ? eq(workAssignment.projectId, q.projectId) : undefined,
      ]),
    );
  }

  @Tenant('teams', TEAM_READ)
  @Get('work-measurements/:id')
  async getWork(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const [m] = await this.measurements(tx, t, [eq(workMeasurement.id, id)]);
      if (!m) throw notFound('Work entry');
      return m;
    });
  }

  /**
   * Completed work: Dr project team cost / Cr team payable, for the team and
   * project. Any advance held for this team on this project is applied in the
   * same entry (Dr team payable / Cr team advances).
   */
  @Tenant('teams', 'team_payment.create')
  @Post('work-measurements')
  async createWork(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(MeasurementInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const { a, teamStatus, teamName, projectCode } = await loadAssignment(tx, t, input.assignmentId, 'team_payment.create');
      if (a.status !== 'active' || teamStatus !== 'active') throw conflict('This assignment is closed');
      let amount: Decimal;
      if (a.unit === 'fixed') {
        if (!input.amount) throw new AppError(400, 'validation_failed', 'Enter the value of this fixed job', { amount: ['Required'] });
        amount = money(input.amount);
      } else {
        if (!input.qty) throw new AppError(400, 'validation_failed', 'Enter the completed quantity', { qty: ['Required'] });
        amount = money(new Decimal(input.qty).times(a.rate!));
        if (amount.lte(0)) throw new AppError(400, 'validation_failed', 'The work value must be more than zero', { qty: ['Too small'] });
      }
      await lockParty(tx, 'team', a.teamId);
      const bal = teamBalance(await dimensionTotals(tx, t.companyId, 'team', { partyId: a.teamId, projectId: a.projectId }));
      const apply = Decimal.max(0, Decimal.min(new Decimal(bal.advance), amount));
      const dims = { teamId: a.teamId, projectId: a.projectId };
      const v = amount.toFixed(2);
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'work_measurement',
        date: input.date,
        memo: `Work · ${teamName} · ${projectCode}${input.qty ? ` · ${input.qty} ${a.unit} × ${a.rate}` : ''}`,
        idempotencyKey: idem,
        lines: [
          { account: 'project_team_cost', debit: v, ...dims },
          { account: 'team_payable', credit: v, ...dims },
          ...(apply.gt(0)
            ? [
                { account: 'team_payable' as const, debit: apply.toFixed(2), ...dims },
                { account: 'team_advances' as const, credit: apply.toFixed(2), ...dims },
              ]
            : []),
        ],
      });
      const [m] = await tx
        .insert(workMeasurement)
        .values({
          companyId: t.companyId,
          assignmentId: a.id,
          date: input.date,
          qty: a.unit === 'fixed' ? null : input.qty!,
          amount: v,
          description: input.description ?? null,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: workMeasurement.id });
      await this.projects.touch(tx, a.projectId);
      await audit(tx, t, 'work.create', 'work_measurement', m!.id, null, { amount: v, assignmentId: a.id });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [m] = await this.measurements(tx, t, [eq(workMeasurement.journalEntryId, entryId)]);
      if (!m) throw notFound('Work entry');
      return m;
    });
  }

  @Tenant('teams', 'entry.reverse')
  @Post('work-measurements/:id/reverse')
  async reverseWork(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'work_measurement', async (tx) => {
      const [m] = await this.measurements(tx, t, [eq(workMeasurement.id, id)]);
      if (!m) throw notFound('Work entry');
      return m;
    });
    res.status(replay ? 200 : 201);
    return this.getWork(t, id);
  }

  // ---------------------------------------------------------------- payments

  private async payment(tx: Tx, t: TenantContext, id: string): Promise<TeamPayment> {
    const [r] = await tx
      .select({
        p: teamPayment,
        team: { id: team.id, code: team.code, name: team.name },
        project: { id: project.id, code: project.code, name: project.name },
        account: { id: moneyAccount.id, name: moneyAccount.name },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(teamPayment)
      .innerJoin(team, eq(team.id, teamPayment.teamId))
      .innerJoin(project, eq(project.id, teamPayment.projectId))
      .innerJoin(moneyAccount, eq(moneyAccount.id, teamPayment.moneyAccountId))
      .leftJoin(appUser, eq(appUser.id, teamPayment.enteredBy))
      .where(and(eq(teamPayment.id, id), eq(teamPayment.companyId, t.companyId)));
    if (!r) throw notFound('Payment');
    assertInScope(t, TEAM_READ, r.p.projectId, 'Payment');
    const p = r.p;
    return {
      id: p.id,
      number: p.number,
      team: r.team,
      project: r.project,
      assignmentId: p.assignmentId,
      date: p.date,
      amount: p.amount,
      appliedToPayable: p.appliedToPayable,
      advance: money(p.amount).minus(p.appliedToPayable).toFixed(2),
      method: p.method,
      reference: p.reference,
      workReference: p.workReference,
      moneyAccount: r.account,
      attachment: await attachmentView(tx, this.storage, t.companyId, p.attachmentId),
      status: p.status,
      journalEntryId: p.journalEntryId,
      reversalEntryId: p.reversalEntryId,
      enteredBy: r.user?.id ? r.user : { id: p.enteredBy, name: 'Former user' },
      createdAt: p.createdAt.toISOString(),
    };
  }

  @Tenant('teams', TEAM_READ)
  @Get('team-payments')
  listPayments(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(PaymentQuery, query);
    return this.db.run(t, async (tx) => {
      const scope = projectScope(t, TEAM_READ);
      const where: (SQL | undefined)[] = [eq(teamPayment.companyId, t.companyId)];
      if (scope !== null) where.push(inArray(teamPayment.projectId, scope.length ? scope : [NONE]));
      if (q.teamId) where.push(eq(teamPayment.teamId, q.teamId));
      if (q.projectId) where.push(eq(teamPayment.projectId, q.projectId));
      if (q.from) where.push(gte(teamPayment.date, q.from));
      if (q.to) where.push(lte(teamPayment.date, q.to));
      if (q.q) where.push(or(ilike(teamPayment.number, `%${q.q}%`), ilike(team.name, `%${q.q}%`), ilike(project.name, `%${q.q}%`)));
      const [total] = await tx.select({ n: count() }).from(teamPayment).innerJoin(team, eq(team.id, teamPayment.teamId)).innerJoin(project, eq(project.id, teamPayment.projectId)).where(and(...where));
      const items = await tx
        .select({
          id: teamPayment.id,
          number: teamPayment.number,
          date: teamPayment.date,
          amount: teamPayment.amount,
          method: teamPayment.method,
          status: teamPayment.status,
          workReference: teamPayment.workReference,
          team: { id: team.id, code: team.code, name: team.name },
          project: { id: project.id, code: project.code, name: project.name },
        })
        .from(teamPayment)
        .innerJoin(team, eq(team.id, teamPayment.teamId))
        .innerJoin(project, eq(project.id, teamPayment.projectId))
        .where(and(...where))
        .orderBy(desc(teamPayment.date), desc(teamPayment.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('teams', TEAM_READ)
  @Get('team-payments/:id')
  getPayment(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.payment(tx, t, id));
  }

  /**
   * Payment voucher: settles the team's unpaid work on this project first
   * (Dr team payable); any excess is held as an advance (Dr team advances).
   * Cr the paying company account. Never a second cost.
   */
  @Tenant('teams', 'team_payment.create')
  @Post('team-payments')
  async createPayment(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(TeamPaymentInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [tm] = await tx.select({ id: team.id, name: team.name }).from(team).where(and(eq(team.id, input.teamId), eq(team.companyId, t.companyId)));
      if (!tm) throw notFound('Team');
      const [p] = await tx.select({ id: project.id, code: project.code }).from(project).where(and(eq(project.id, input.projectId), eq(project.companyId, t.companyId)));
      if (!p) throw notFound('Project');
      assertInScope(t, 'team_payment.create', p.id);
      if (input.assignmentId) {
        const { a } = await loadAssignment(tx, t, input.assignmentId, 'team_payment.create');
        if (a.teamId !== tm.id || a.projectId !== p.id) throw new AppError(400, 'validation_failed', 'This job is for another team or project', { assignmentId: ['Does not match'] });
      }
      const acc = await resolveMoneyAccount(tx, t, input.moneyAccountId);
      await assertAttachmentUsable(tx, t, input.attachmentId);
      await lockParty(tx, 'team', tm.id);
      const bal = teamBalance(await dimensionTotals(tx, t.companyId, 'team', { partyId: tm.id, projectId: p.id }));
      const amount = money(input.amount);
      const applied = Decimal.max(0, Decimal.min(new Decimal(bal.payable), amount));
      const advance = amount.minus(applied);
      const dims = { teamId: tm.id, projectId: p.id };
      const number = await nextDocumentNumber(tx, t.companyId, 'team_payment');
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'team_payment',
        date: input.date,
        memo: `Team payment ${number} · ${tm.name} · ${p.code}`,
        idempotencyKey: idem,
        lines: [
          ...(applied.gt(0) ? [{ account: 'team_payable' as const, debit: applied.toFixed(2), ...dims }] : []),
          ...(advance.gt(0) ? [{ account: 'team_advances' as const, debit: advance.toFixed(2), ...dims }] : []),
          { account: { id: acc.ledgerAccountId }, credit: amount.toFixed(2), ...dims },
        ],
      });
      const [row] = await tx
        .insert(teamPayment)
        .values({
          companyId: t.companyId,
          number,
          teamId: tm.id,
          projectId: p.id,
          assignmentId: input.assignmentId ?? null,
          date: input.date,
          amount: amount.toFixed(2),
          appliedToPayable: applied.toFixed(2),
          method: input.method,
          reference: input.reference ?? null,
          workReference: input.workReference ?? null,
          moneyAccountId: acc.id,
          attachmentId: input.attachmentId ?? null,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: teamPayment.id });
      await this.projects.touch(tx, p.id);
      await audit(tx, t, 'team_payment.create', 'team_payment', row!.id, null, { number, amount: input.amount, projectId: p.id });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: teamPayment.id }).from(teamPayment).where(eq(teamPayment.journalEntryId, entryId));
      if (!r) throw notFound('Payment');
      return this.payment(tx, t, r.id);
    });
  }

  @Tenant('teams', 'entry.reverse')
  @Post('team-payments/:id/reverse')
  async reversePayment(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'team_payment', (tx) => this.payment(tx, t, id));
    res.status(replay ? 200 : 201);
    return this.getPayment(t, id);
  }

  @Tenant('teams', TEAM_READ)
  @Get('team-payments/:id/document')
  async document(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const { p, brand } = await this.db.run(t, async (tx) => ({ p: await this.payment(tx, t, id), brand: await this.documents.brand(tx, t.companyId) }));
    await this.documents.send(res, format, p.number, this.documents.teamPayment(brand, p));
  }
}
