import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  ContractInput,
  CreateProjectInput,
  ListQuery,
  type ProjectDetail,
  ProjectStatus,
  SetBudgetInput,
  SetPaymentStagesInput,
  SetProjectStageInput,
  StageTemplateInput,
  UpdateContractInput,
  UpdateProjectInput,
  VariationInput,
} from '@seds/contracts';
import {
  contract,
  contractLine,
  contractVariation,
  customer,
  paymentStage,
  project,
  projectAssignment,
  projectBudgetLine,
  projectStageLog,
  quotation,
  quotationLine,
  stageTemplate,
  type Tx,
} from '@seds/db';
import { Decimal, revisedValue } from '@seds/domain';
import { isPermissionKey, type PermissionKey } from '@seds/permissions';
import { and, asc, count, desc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { assertAttachmentUsable } from '../attachments/attachments';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, forbidden, notFound, parse } from '../common/errors';
import { assertInScope, holds, inScope, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { nextDocumentNumber } from '../finance/posting.service';
import { StorageService } from '../storage/storage.service';
import { ProjectsService } from './projects.service';
import { isAreaType, serviceRows, value } from './value';
import { loadContractView } from './views';

const NONE = '00000000-0000-0000-0000-000000000000';
/** Permissions that let a user open a project page. */
const VIEW: PermissionKey[] = ['dashboard.project', 'project.update_stage', 'project.create'];

const ProjectListQuery = ListQuery.extend({
  status: ProjectStatus.optional(),
  customerId: z.uuid().optional(),
  /** ?recent=5: the five most recently updated projects. */
  recent: z.coerce.number().int().min(1).max(20).optional(),
});
const OptionsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  /** Narrow to projects where the user may use this permission (e.g. receipt.create). */
  permission: z.string().optional(),
});

function scopeFilter(scope: string[] | null): SQL | undefined {
  if (scope === null) return undefined;
  return inArray(project.id, scope.length ? scope : [NONE]);
}

/** Projects, their contracts, variations, payment stages, budgets and stage tracking. */
@Controller()
export class ProjectsController {
  constructor(
    private readonly db: TenantDb,
    private readonly projects: ProjectsService,
    private readonly storage: StorageService,
  ) {}

  private async project(tx: Tx, companyId: string, id: string) {
    const [p] = await tx.select().from(project).where(and(eq(project.id, id), eq(project.companyId, companyId)));
    if (!p) throw notFound('Project');
    return p;
  }

  private async contractOf(tx: Tx, t: TenantContext, contractId: string) {
    const [c] = await tx.select().from(contract).where(and(eq(contract.id, contractId), eq(contract.companyId, t.companyId)));
    if (!c) throw notFound('Contract');
    assertInScope(t, ['contract.create'], c.projectId, 'Contract');
    return c;
  }

  async detail(tx: Tx, t: TenantContext, id: string): Promise<ProjectDetail> {
    const [row] = await tx
      .select({ p: project, c: { id: customer.id, code: customer.code, name: customer.name, phone: customer.phone }, stage: stageTemplate.name })
      .from(project)
      .innerJoin(customer, eq(customer.id, project.customerId))
      .leftJoin(stageTemplate, eq(stageTemplate.id, project.currentStageId))
      .where(and(eq(project.id, id), eq(project.companyId, t.companyId)));
    if (!row || !inScope(t, VIEW, id)) throw notFound('Project');
    const { p } = row;
    const log = await tx
      .select({ id: projectStageLog.id, stage: stageTemplate.name, date: projectStageLog.date, note: projectStageLog.note, createdAt: projectStageLog.createdAt })
      .from(projectStageLog)
      .innerJoin(stageTemplate, eq(stageTemplate.id, projectStageLog.stageId))
      .where(eq(projectStageLog.projectId, id))
      .orderBy(desc(projectStageLog.date), desc(projectStageLog.createdAt));
    // Contract figures and money cards only for users who hold the project dashboard for this project.
    const money = holds(t, 'dashboard.project') && inScope(t, 'dashboard.project', id);
    const cv = money ? await loadContractView(tx, this.storage, t.companyId, id) : null;
    const assigned = holds(t, 'user.manage')
      ? await tx.select({ userId: projectAssignment.userId }).from(projectAssignment).where(eq(projectAssignment.projectId, id))
      : [];
    return {
      id: p.id,
      code: p.code,
      name: p.name,
      customerId: p.customerId,
      customerName: row.c.name,
      customer: row.c,
      siteAddress: p.siteAddress,
      status: p.status,
      currentStage: row.stage,
      currentStageId: p.currentStageId,
      lastActivityAt: p.lastActivityAt.toISOString(),
      startDate: p.startDate,
      expectedCompletion: p.expectedCompletion,
      contractValue: cv?.revisedValue ?? null,
      stageLog: log.map((l) => ({ ...l, createdAt: l.createdAt.toISOString() })),
      contract: cv,
      financials: money ? await this.projects.financials(tx, t.companyId, id, cv) : null,
      assignedUserIds: assigned.map((a) => a.userId),
    };
  }

  // ---------------------------------------------------------------------------
  // Pickers and lists

  /** Minimal project list (id, code, name, customer) for pickers. Never carries money. */
  @Tenant('core', 'party.read_minimal')
  @Get('projects/options')
  options(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(OptionsQuery, query);
    return this.db.run(t, async (tx) => {
      const where: (SQL | undefined)[] = [eq(project.companyId, t.companyId)];
      if (q.permission) {
        if (!isPermissionKey(q.permission)) throw new AppError(400, 'validation_failed', 'Unknown permission');
        where.push(scopeFilter(projectScope(t, q.permission)));
      }
      if (q.q) where.push(or(ilike(project.name, `%${q.q}%`), ilike(project.code, `%${q.q}%`), ilike(customer.name, `%${q.q}%`)));
      return tx
        .select({ id: project.id, code: project.code, name: project.name, customerName: customer.name, status: project.status })
        .from(project)
        .innerJoin(customer, eq(customer.id, project.customerId))
        .where(and(...where))
        .orderBy(desc(project.lastActivityAt))
        .limit(200);
    });
  }

  @Tenant('projects', VIEW)
  @Get('projects')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(ProjectListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: (SQL | undefined)[] = [eq(project.companyId, t.companyId), scopeFilter(projectScope(t, VIEW))];
      if (q.status) where.push(eq(project.status, q.status));
      if (q.customerId) where.push(eq(project.customerId, q.customerId));
      if (q.q) {
        where.push(or(ilike(project.name, `%${q.q}%`), ilike(project.code, `%${q.q}%`), ilike(customer.name, `%${q.q}%`), ilike(project.siteAddress, `%${q.q}%`)));
      }
      const limit = q.recent ?? q.limit;
      const page = q.recent ? 1 : q.page;
      const [total] = await tx.select({ n: count() }).from(project).innerJoin(customer, eq(customer.id, project.customerId)).where(and(...where));
      const rows = await tx
        .select({
          id: project.id,
          code: project.code,
          name: project.name,
          customerId: project.customerId,
          customerName: customer.name,
          siteAddress: project.siteAddress,
          status: project.status,
          currentStage: stageTemplate.name,
          lastActivityAt: project.lastActivityAt,
          originalValue: contract.originalValue,
          contractId: contract.id,
        })
        .from(project)
        .innerJoin(customer, eq(customer.id, project.customerId))
        .leftJoin(stageTemplate, eq(stageTemplate.id, project.currentStageId))
        .leftJoin(contract, eq(contract.projectId, project.id))
        .where(and(...where))
        .orderBy(desc(project.lastActivityAt))
        .limit(limit)
        .offset((page - 1) * limit);
      const showValue = holds(t, 'dashboard.project');
      const contractIds = rows.flatMap((r) => (r.contractId ? [r.contractId] : []));
      const variations = showValue && contractIds.length
        ? await tx.select().from(contractVariation).where(inArray(contractVariation.contractId, contractIds))
        : [];
      const items = rows.map(({ originalValue, contractId, ...r }) => {
        let contractValue: string | null = null;
        if (showValue && originalValue && inScope(t, 'dashboard.project', r.id)) {
          contractValue = revisedValue(originalValue, variations.filter((v) => v.contractId === contractId)).toFixed(2);
        }
        return { ...r, lastActivityAt: r.lastActivityAt.toISOString(), contractValue };
      });
      return { items, total: total?.n ?? 0, page, limit };
    });
  }

  @Tenant('projects', VIEW)
  @Get('projects/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.detail(tx, t, id));
  }

  /** Payment stage names for the receipt form. Names only: entering a payment does not need contract figures. */
  @Tenant('sales', 'receipt.create')
  @Get('projects/:id/payment-stages')
  paymentStages(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      await this.project(tx, t.companyId, id);
      assertInScope(t, 'receipt.create', id);
      return tx
        .select({ id: paymentStage.id, name: paymentStage.name, sequence: paymentStage.sequence })
        .from(paymentStage)
        .innerJoin(contract, eq(contract.id, paymentStage.contractId))
        .where(and(eq(contract.projectId, id), eq(contract.companyId, t.companyId)))
        .orderBy(asc(paymentStage.sequence));
    });
  }

  // ---------------------------------------------------------------------------
  // Create and edit

  /** Creates a project with its contract and payment schedule, or from an accepted quotation. */
  @Tenant('projects', 'project.create')
  @Post('projects')
  create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(CreateProjectInput, body);
    if (!holds(t, 'contract.create')) throw forbidden('Creating a project also creates its contract; you need the contract permission');
    if (!t.modules.includes('sales')) throw new AppError(404, 'module_disabled', 'Contracts are not enabled for your company');
    return this.db.run(t, async (tx) => {
      let customerId = input.customerId;
      let c: z.output<typeof ContractInput>;
      let quotationId: string | null = null;
      if (input.fromQuotationId) {
        const [q] = await tx.select().from(quotation).where(and(eq(quotation.id, input.fromQuotationId), eq(quotation.companyId, t.companyId))).for('update');
        if (!q) throw notFound('Quotation');
        if (q.status !== 'accepted') throw conflict('Record the customer’s acceptance of the quotation first');
        const [dup] = await tx.select({ projectId: contract.projectId }).from(contract).where(eq(contract.quotationId, q.id));
        if (dup) throw conflict('A project already exists for this quotation');
        if (customerId && customerId !== q.customerId) throw new AppError(400, 'validation_failed', 'The quotation belongs to another customer');
        customerId = q.customerId;
        quotationId = q.id;
        const lines = await tx.select().from(quotationLine).where(eq(quotationLine.quotationId, q.id)).orderBy(asc(quotationLine.sort));
        c = {
          contractType: q.contractType,
          coveredArea: q.coveredArea,
          rate: q.rate,
          baseValue: isAreaType(q.contractType) || Number(q.baseValue) <= 0 ? null : q.baseValue,
          discount: q.discount,
          services: lines.map((l) => ({ description: l.description, calcType: l.calcType, qty: l.qty, rate: l.rate, amount: l.amount })),
          floors: isAreaType(q.contractType) ? q.floors.map((f) => ({ description: f.description, area: f.area, rate: f.rate ?? null })) : [],
          ...(input.contract ? { scope: input.contract.scope, signedRef: input.contract.signedRef, attachmentId: input.contract.attachmentId } : {}),
        };
      } else {
        c = ContractInput.parse(input.contract);
      }
      const [cu] = await tx.select({ id: customer.id }).from(customer).where(and(eq(customer.id, customerId!), eq(customer.companyId, t.companyId)));
      if (!cu) throw new AppError(400, 'validation_failed', 'Choose a customer', { customerId: ['Unknown customer'] });
      await assertAttachmentUsable(tx, t, c.attachmentId);

      const v = value({
        ...c,
        floors: c.floors.map((f) => ({ area: f.area, rate: f.rate })),
      });
      const code = await nextDocumentNumber(tx, t.companyId, 'project');
      const [p] = await tx
        .insert(project)
        .values({
          companyId: t.companyId,
          code,
          name: input.name,
          customerId: customerId!,
          siteAddress: input.siteAddress ?? null,
          startDate: input.startDate ?? null,
          expectedCompletion: input.expectedCompletion ?? null,
          createdBy: t.userId,
        })
        .returning({ id: project.id });
      const [k] = await tx
        .insert(contract)
        .values({
          companyId: t.companyId,
          projectId: p!.id,
          quotationId,
          contractType: c.contractType,
          scope: c.scope ?? null,
          coveredArea: v.coveredArea ? v.coveredArea.toFixed(2) : null,
          rate: isAreaType(c.contractType) ? (c.rate ?? null) : null,
          baseValue: v.base.toFixed(2),
          extrasValue: v.extras.toFixed(2),
          discount: v.discount.toFixed(2),
          originalValue: v.total.toFixed(2),
          signedRef: c.signedRef ?? null,
          attachmentId: c.attachmentId ?? null,
          createdBy: t.userId,
        })
        .returning({ id: contract.id });
      const lines = [
        ...c.floors.map((f, i) => ({
          kind: 'floor' as const,
          description: f.description,
          calcType: null,
          area: f.area,
          qty: null,
          rate: f.rate ?? c.rate ?? null,
          amount: v.floors[i]!.toFixed(2),
          sort: i,
        })),
        ...serviceRows(c.services, v.services).map((s) => ({ ...s, kind: 'service' as const, area: null, sort: 100 + s.sort })),
      ];
      if (lines.length) await tx.insert(contractLine).values(lines.map((l) => ({ ...l, companyId: t.companyId, contractId: k!.id })));
      await this.projects.writeStages(tx, t.companyId, k!.id, v.total, input.paymentStages);
      await audit(tx, t, 'project.create', 'project', p!.id, null, { code, name: input.name, contractValue: v.total.toFixed(2), quotationId });
      return this.detail(tx, t, p!.id);
    });
  }

  @Tenant('projects', 'project.create')
  @Patch('projects/:id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateProjectInput, body);
    return this.db.run(t, async (tx) => {
      const before = await this.project(tx, t.companyId, id);
      assertInScope(t, 'project.create', id);
      await tx.update(project).set({ ...input, updatedAt: new Date(), lastActivityAt: new Date() }).where(eq(project.id, id));
      await audit(tx, t, 'project.update', 'project', id, before, input);
      return this.detail(tx, t, id);
    });
  }

  /** Records the current construction stage. No financial effect, and never makes a payment due. */
  @Tenant('projects', 'project.update_stage')
  @Post('projects/:id/stage')
  @HttpCode(200)
  setStage(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(SetProjectStageInput, body);
    return this.db.run(t, async (tx) => {
      await this.project(tx, t.companyId, id);
      assertInScope(t, 'project.update_stage', id);
      const [s] = await tx
        .select({ id: stageTemplate.id, status: stageTemplate.status })
        .from(stageTemplate)
        .where(and(eq(stageTemplate.id, input.stageId), eq(stageTemplate.companyId, t.companyId)));
      if (!s || s.status !== 'active') throw new AppError(400, 'validation_failed', 'Choose a stage', { stageId: ['Unknown stage'] });
      await tx.insert(projectStageLog).values({ companyId: t.companyId, projectId: id, stageId: s.id, date: input.date, note: input.note ?? null, createdBy: t.userId });
      await tx.update(project).set({ currentStageId: s.id, lastActivityAt: new Date() }).where(eq(project.id, id));
      await audit(tx, t, 'project.stage', 'project', id, null, input);
      return this.detail(tx, t, id);
    });
  }

  /** Optional estimated budget by cost category, compared with actual costs on the project page. */
  @Tenant('projects', 'project.create')
  @Put('projects/:id/budget')
  setBudget(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(SetBudgetInput, body);
    return this.db.run(t, async (tx) => {
      await this.project(tx, t.companyId, id);
      assertInScope(t, 'project.create', id);
      await tx.delete(projectBudgetLine).where(eq(projectBudgetLine.projectId, id));
      const lines = input.lines.filter((l) => new Decimal(l.amount).gt(0));
      if (new Set(lines.map((l) => l.category)).size !== lines.length) throw new AppError(400, 'validation_failed', 'One amount per category');
      if (lines.length) await tx.insert(projectBudgetLine).values(lines.map((l) => ({ ...l, companyId: t.companyId, projectId: id })));
      await audit(tx, t, 'project.budget', 'project', id, null, input);
      return this.detail(tx, t, id);
    });
  }

  // ---------------------------------------------------------------------------
  // Contracts

  @Tenant('sales', 'contract.create')
  @Patch('contracts/:id')
  updateContract(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateContractInput, body);
    return this.db.run(t, async (tx) => {
      const c = await this.contractOf(tx, t, id);
      await assertAttachmentUsable(tx, t, input.attachmentId);
      await tx.update(contract).set({ ...input, updatedAt: new Date() }).where(eq(contract.id, id));
      await audit(tx, t, 'contract.update', 'contract', id, { scope: c.scope, signedRef: c.signedRef, attachmentId: c.attachmentId }, input);
      return this.detail(tx, t, c.projectId);
    });
  }

  /** A dated addition or reduction. The original value stays visible; the schedule is updated separately. */
  @Tenant('sales', 'contract.create')
  @Post('contracts/:id/variations')
  addVariation(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(VariationInput, body);
    return this.db.run(t, async (tx) => {
      const c = await this.contractOf(tx, t, id);
      const cv = await loadContractView(tx, this.storage, t.companyId, c.projectId);
      if (input.kind === 'reduction' && cv && new Decimal(cv.revisedValue).minus(input.amount).lte(0)) {
        throw new AppError(400, 'validation_failed', 'A reduction cannot take the contract value to zero', { amount: ['Too large'] });
      }
      const [v] = await tx.insert(contractVariation).values({ ...input, companyId: t.companyId, contractId: id, createdBy: t.userId }).returning({ id: contractVariation.id });
      await this.projects.touch(tx, c.projectId);
      await audit(tx, t, 'contract.variation', 'contract_variation', v!.id, null, input);
      return this.detail(tx, t, c.projectId);
    });
  }

  @Tenant('sales', 'contract.create')
  @Put('contracts/:id/payment-stages')
  setStages(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(SetPaymentStagesInput, body);
    return this.db.run(t, async (tx) => {
      const c = await this.contractOf(tx, t, id);
      const cv = await loadContractView(tx, this.storage, t.companyId, c.projectId);
      await this.projects.writeStages(tx, t.companyId, id, cv!.revisedValue, input.stages);
      // An amount below what was already received on a stage would hide money.
      const after = await loadContractView(tx, this.storage, t.companyId, c.projectId);
      if (after!.stages.some((s) => new Decimal(s.received).gt(s.amount))) throw conflict('A stage amount cannot be less than what was already received on it');
      await audit(tx, t, 'contract.payment_stages', 'contract', id, cv!.stages, input.stages);
      return this.detail(tx, t, c.projectId);
    });
  }

  /** Marks a payment stage as due. Due is always set explicitly, never inferred from the construction stage. */
  @Tenant('sales', 'contract.create')
  @Post('payment-stages/:id/mark-due')
  @HttpCode(200)
  markDue(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { due } = parse(z.object({ due: z.boolean().default(true) }), body ?? {});
    return this.db.run(t, async (tx) => {
      const [s] = await tx.select().from(paymentStage).where(and(eq(paymentStage.id, id), eq(paymentStage.companyId, t.companyId)));
      if (!s) throw notFound('Payment stage');
      const c = await this.contractOf(tx, t, s.contractId);
      await tx.update(paymentStage).set({ becameDueAt: due ? (s.becameDueAt ?? new Date()) : null }).where(eq(paymentStage.id, id));
      await this.projects.touch(tx, c.projectId);
      await audit(tx, t, due ? 'payment_stage.due' : 'payment_stage.not_due', 'payment_stage', id, null, { due });
      return this.detail(tx, t, c.projectId);
    });
  }

  // ---------------------------------------------------------------------------
  // Stage templates

  @Tenant('core', 'member')
  @Get('stages')
  stages(@TenantCtx() t: TenantContext) {
    return this.db.run(t, (tx) =>
      tx.select().from(stageTemplate).where(eq(stageTemplate.companyId, t.companyId)).orderBy(asc(stageTemplate.sequence), asc(stageTemplate.name)),
    );
  }

  @Tenant('projects', 'project.create')
  @Post('stages')
  addStage(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(StageTemplateInput, body);
    return this.db.run(t, async (tx) => {
      const [s] = await tx.insert(stageTemplate).values({ ...input, companyId: t.companyId }).returning();
      await audit(tx, t, 'stage.create', 'stage_template', s!.id, null, input);
      return s;
    });
  }

  @Tenant('projects', 'project.create')
  @Patch('stages/:id')
  updateStage(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(StageTemplateInput.partial(), body);
    return this.db.run(t, async (tx) => {
      const [s] = await tx.update(stageTemplate).set(input).where(and(eq(stageTemplate.id, id), eq(stageTemplate.companyId, t.companyId))).returning();
      if (!s) throw notFound('Stage');
      await audit(tx, t, 'stage.update', 'stage_template', id, null, input);
      return s;
    });
  }
}
