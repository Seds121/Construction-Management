import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { AllocateReceiptInput, IDEMPOTENCY_HEADER, type Receipt, ReceiptInput, ReceiptListQuery, ReverseEntryInput } from '@seds/contracts';
import { clientReceipt, contract, customer, moneyAccount, paymentStage, project, receiptAllocation, type Tx } from '@seds/db';
import { Decimal, sumMoney } from '@seds/domain';
import type { PermissionKey } from '@seds/permissions';
import { and, count, desc, eq, gte, ilike, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { assertAttachmentUsable } from '../attachments/attachments';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { assertInScope, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey, runReverseHook } from '../finance/reverse-hooks';
import { StorageService } from '../storage/storage.service';
import { ProjectsService } from './projects.service';
import { loadReceipt } from './views';

/** Who may read receipts: those who enter them, and those who see balances or the ledger. */
const READ: PermissionKey[] = ['receipt.create', 'party.read_balance', 'ledger.read'];
const NONE = '00000000-0000-0000-0000-000000000000';

ON_REVERSE.client_receipt = async (tx, entryId, reversalId) => {
  const [r] = await tx
    .update(clientReceipt)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(clientReceipt.journalEntryId, entryId))
    .returning({ projectId: clientReceipt.projectId });
  if (r) await tx.update(project).set({ lastActivityAt: new Date() }).where(eq(project.id, r.projectId));
};

/**
 * Client payments. Posting: Dr company account / Cr customer deposits, with
 * customer and project on both lines. Receipts are not revenue: they are held
 * as customer deposits until a revenue rule is confirmed.
 */
@Controller('receipts')
export class ReceiptsController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly projects: ProjectsService,
    private readonly storage: StorageService,
    private readonly documents: DocumentsService,
  ) {}

  private async scoped(tx: Tx, t: TenantContext, id: string): Promise<Receipt> {
    const r = await loadReceipt(tx, this.storage, t.companyId, id);
    assertInScope(t, READ, r.project.id, 'Receipt');
    return r;
  }

  /**
   * Validates and writes stage allocations. Stages are locked so two receipts
   * cannot both fill the same stage; each allocation is capped at what the stage still needs.
   */
  private async allocate(tx: Tx, t: TenantContext, receiptId: string, projectId: string, available: Decimal, allocations: { paymentStageId: string; amount: string }[]) {
    if (!allocations.length) return;
    const total = sumMoney(allocations.map((a) => a.amount));
    if (total.gt(available)) throw new AppError(400, 'validation_failed', 'Allocations are more than the unapplied amount of the receipt', { allocations: ['Too much'] });
    const ids = [...new Set(allocations.map((a) => a.paymentStageId))];
    if (ids.length !== allocations.length) throw new AppError(400, 'validation_failed', 'Each stage once per receipt', { allocations: ['Duplicate stage'] });
    const stages = await tx
      .select({ id: paymentStage.id, name: paymentStage.name, amount: paymentStage.amount, projectId: contract.projectId })
      .from(paymentStage)
      .innerJoin(contract, eq(contract.id, paymentStage.contractId))
      .where(and(inArray(paymentStage.id, ids), eq(paymentStage.companyId, t.companyId)))
      .for('update', { of: paymentStage });
    for (const a of allocations) {
      const s = stages.find((x) => x.id === a.paymentStageId);
      if (!s || s.projectId !== projectId) throw new AppError(400, 'validation_failed', 'Choose a payment stage of this project', { allocations: ['Unknown stage'] });
      const [got] = await tx
        .select({ sum: sumOf(receiptAllocation.amount) })
        .from(receiptAllocation)
        .innerJoin(clientReceipt, eq(clientReceipt.id, receiptAllocation.receiptId))
        .where(and(eq(receiptAllocation.paymentStageId, s.id), eq(clientReceipt.status, 'posted')));
      const outstanding = new Decimal(s.amount).minus(got?.sum ?? '0');
      if (new Decimal(a.amount).gt(outstanding)) {
        throw new AppError(400, 'validation_failed', `Only ${outstanding.toFixed(2)} is still unpaid on ${s.name}; keep the rest as an advance`, { allocations: ['More than the stage needs'] });
      }
    }
    await tx.insert(receiptAllocation).values(allocations.map((a) => ({ ...a, companyId: t.companyId, receiptId, createdBy: t.userId })));
  }

  @Tenant('sales', READ)
  @Get()
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(ReceiptListQuery, query);
    return this.db.run(t, async (tx) => {
      const scope = projectScope(t, READ);
      const where: (SQL | undefined)[] = [eq(clientReceipt.companyId, t.companyId)];
      if (scope !== null) where.push(inArray(clientReceipt.projectId, scope.length ? scope : [NONE]));
      if (q.projectId) where.push(eq(clientReceipt.projectId, q.projectId));
      if (q.customerId) where.push(eq(clientReceipt.customerId, q.customerId));
      if (q.from) where.push(gte(clientReceipt.date, q.from));
      if (q.to) where.push(lte(clientReceipt.date, q.to));
      if (q.q) where.push(or(ilike(clientReceipt.number, `%${q.q}%`), ilike(customer.name, `%${q.q}%`), ilike(project.name, `%${q.q}%`), ilike(clientReceipt.reference, `%${q.q}%`)));
      const base = tx
        .select({ n: count() })
        .from(clientReceipt)
        .innerJoin(customer, eq(customer.id, clientReceipt.customerId))
        .innerJoin(project, eq(project.id, clientReceipt.projectId))
        .where(and(...where));
      const [total] = await base;
      const rows = await tx
        .select({
          id: clientReceipt.id,
          number: clientReceipt.number,
          date: clientReceipt.date,
          amount: clientReceipt.amount,
          method: clientReceipt.method,
          reference: clientReceipt.reference,
          status: clientReceipt.status,
          customer: { id: customer.id, code: customer.code, name: customer.name },
          project: { id: project.id, code: project.code, name: project.name },
        })
        .from(clientReceipt)
        .innerJoin(customer, eq(customer.id, clientReceipt.customerId))
        .innerJoin(project, eq(project.id, clientReceipt.projectId))
        .where(and(...where))
        .orderBy(desc(clientReceipt.date), desc(clientReceipt.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items: rows, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('sales', READ)
  @Get(':id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.scoped(tx, t, id));
  }

  @Tenant('sales', 'receipt.create')
  @Post()
  async create(
    @TenantCtx() t: TenantContext,
    @Body() body: unknown,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const input = parse(ReceiptInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [p] = await tx
        .select({ id: project.id, customerId: project.customerId, name: project.name, code: project.code })
        .from(project)
        .where(and(eq(project.id, input.projectId), eq(project.companyId, t.companyId)));
      if (!p) throw notFound('Project');
      assertInScope(t, 'receipt.create', p.id);
      if (input.customerId && input.customerId !== p.customerId) {
        throw new AppError(400, 'validation_failed', 'This project belongs to another customer', { customerId: ['Does not match the project'] });
      }
      const accountId = input.moneyAccountId ?? (await this.projects.defaultMoneyAccount(tx, t.companyId));
      const [acc] = accountId
        ? await tx
            .select({ id: moneyAccount.id, ledgerAccountId: moneyAccount.ledgerAccountId, status: moneyAccount.status })
            .from(moneyAccount)
            .where(and(eq(moneyAccount.id, accountId), eq(moneyAccount.companyId, t.companyId)))
        : [];
      if (!acc || acc.status !== 'active') throw new AppError(400, 'validation_failed', 'Choose the receiving account', { moneyAccountId: ['Unknown account'] });
      await assertAttachmentUsable(tx, t, input.attachmentId);

      const number = await nextDocumentNumber(tx, t.companyId, 'receipt');
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'client_receipt',
        date: input.date,
        memo: `Receipt ${number} · ${p.code} ${p.name}`,
        idempotencyKey: idem,
        lines: [
          { account: { id: acc.ledgerAccountId }, debit: input.amount, customerId: p.customerId, projectId: p.id },
          { account: 'customer_deposits', credit: input.amount, customerId: p.customerId, projectId: p.id },
        ],
      });
      const [r] = await tx
        .insert(clientReceipt)
        .values({
          companyId: t.companyId,
          number,
          customerId: p.customerId,
          projectId: p.id,
          date: input.date,
          amount: input.amount,
          method: input.method,
          reference: input.reference ?? null,
          description: input.description ?? null,
          attachmentId: input.attachmentId ?? null,
          moneyAccountId: acc.id,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: clientReceipt.id });
      await this.allocate(tx, t, r!.id, p.id, new Decimal(input.amount), input.allocations);
      await this.projects.touch(tx, p.id);
      await audit(tx, t, 'receipt.create', 'client_receipt', r!.id, null, { number, amount: input.amount, projectId: p.id });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: clientReceipt.id }).from(clientReceipt).where(eq(clientReceipt.journalEntryId, entryId));
      if (!r) throw notFound('Receipt');
      return loadReceipt(tx, this.storage, t.companyId, r.id);
    });
  }

  /** Applies the unallocated (advance) part of a receipt to payment stages. No ledger effect. */
  @Tenant('sales', 'receipt.create')
  @Post(':id/allocate')
  allocateLater(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(AllocateReceiptInput, body);
    return this.db.run(t, async (tx) => {
      const [locked] = await tx.select({ id: clientReceipt.id }).from(clientReceipt).where(and(eq(clientReceipt.id, id), eq(clientReceipt.companyId, t.companyId))).for('update');
      if (!locked) throw notFound('Receipt');
      const r = await loadReceipt(tx, this.storage, t.companyId, id);
      assertInScope(t, 'receipt.create', r.project.id, 'Receipt');
      if (r.status !== 'posted') throw conflict('This receipt has been reversed');
      await this.allocate(tx, t, id, r.project.id, new Decimal(r.unallocated), input.allocations);
      await audit(tx, t, 'receipt.allocate', 'client_receipt', id, null, input);
      return loadReceipt(tx, this.storage, t.companyId, id);
    });
  }

  /** Reverses a receipt: posts the mirror entry and marks the receipt reversed. Both stay in history. */
  @Tenant('sales', 'entry.reverse')
  @Post(':id/reverse')
  async reverse(
    @TenantCtx() t: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @Headers(IDEMPOTENCY_HEADER) key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { reason } = parse(ReverseEntryInput, body);
    const idem = requireKey(key);
    const { replay } = await this.posting.once(t, idem, async (tx) => {
      const r = await this.scoped(tx, t, id);
      if (r.status === 'reversed') throw new AppError(409, 'already_reversed', 'This receipt has already been reversed');
      const reversal = await this.posting.reverse(tx, t, r.journalEntryId, reason, idem);
      await runReverseHook(tx, 'client_receipt', r.journalEntryId, reversal, { t, posting: this.posting, key: idem });
      return reversal;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, (tx) => loadReceipt(tx, this.storage, t.companyId, id));
  }

  @Tenant('sales', READ)
  @Get(':id/document')
  async document(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const { r, brand } = await this.db.run(t, async (tx) => ({ r: await this.scoped(tx, t, id), brand: await this.documents.brand(tx, t.companyId) }));
    await this.documents.send(res, format, r.number, this.documents.receipt(brand, r));
  }
}

function sumOf(col: typeof receiptAllocation.amount) {
  return sql<string>`coalesce(sum(${col}), 0)::text`;
}
