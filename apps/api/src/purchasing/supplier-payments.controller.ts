import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { ApplyAdvanceInput, IDEMPOTENCY_HEADER, ListQuery, ReverseEntryInput, type SupplierPayment, SupplierPaymentInput } from '@seds/contracts';
import { appUser, moneyAccount, project, purchaseInvoice, supplier, supplierPayment, supplierPaymentAllocation, type Tx } from '@seds/db';
import { Decimal, money, sumMoney } from '@seds/domain';
import { and, asc, count, desc, eq, exists, gte, ilike, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { assertAttachmentUsable, attachmentView } from '../attachments/attachments';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { inScope, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { resolveMoneyAccount } from '../finance/money-account';
import { lockParty, normalizeParty } from '../finance/party-balances';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey } from '../finance/reverse-hooks';
import { reverseRecord } from '../finance/reverse-record';
import { ProjectsService } from '../sales/projects.service';
import { StorageService } from '../storage/storage.service';
import { invoiceBalances } from './invoices';
import { PURCHASE_READ } from './suppliers.controller';

const NONE = '00000000-0000-0000-0000-000000000000';
const PaymentListQuery = ListQuery.extend({ supplierId: z.uuid().optional(), projectId: z.uuid().optional(), from: z.iso.date().optional(), to: z.iso.date().optional() });

ON_REVERSE.supplier_payment = async (tx, entryId, reversalId, ctx) => {
  const [p] = await tx
    .update(supplierPayment)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(supplierPayment.journalEntryId, entryId))
    .returning({ supplierId: supplierPayment.supplierId });
  if (p) await normalizeParty(tx, ctx, 'supplier', p.supplierId, null);
};

/**
 * Supplier payments. One payment can settle several invoices across sites;
 * what is not allocated is held as a supplier advance and can be applied to
 * invoices later. Paying an invoice never records a new material cost.
 */
@Controller('supplier-payments')
export class SupplierPaymentsController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly projects: ProjectsService,
    private readonly storage: StorageService,
    private readonly documents: DocumentsService,
  ) {}

  async load(tx: Tx, t: TenantContext, id: string): Promise<SupplierPayment> {
    const [r] = await tx
      .select({
        p: supplierPayment,
        supplier: { id: supplier.id, code: supplier.code, name: supplier.name },
        account: { id: moneyAccount.id, name: moneyAccount.name },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(supplierPayment)
      .innerJoin(supplier, eq(supplier.id, supplierPayment.supplierId))
      .innerJoin(moneyAccount, eq(moneyAccount.id, supplierPayment.moneyAccountId))
      .leftJoin(appUser, eq(appUser.id, supplierPayment.enteredBy))
      .where(and(eq(supplierPayment.id, id), eq(supplierPayment.companyId, t.companyId)));
    if (!r) throw notFound('Payment');
    const allocs = await tx
      .select({
        invoiceId: purchaseInvoice.id,
        invoiceNumber: purchaseInvoice.number,
        invoiceRef: purchaseInvoice.invoiceRef,
        project: { id: project.id, code: project.code, name: project.name },
        amount: supplierPaymentAllocation.amount,
        entryId: supplierPaymentAllocation.journalEntryId,
        reversed: sql<boolean>`exists (select 1 from journal_entry je where je.reverses_id = ${supplierPaymentAllocation.journalEntryId})`,
      })
      .from(supplierPaymentAllocation)
      .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, supplierPaymentAllocation.invoiceId))
      .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
      .where(eq(supplierPaymentAllocation.paymentId, id))
      .orderBy(asc(supplierPaymentAllocation.createdAt));
    // A project-scoped user sees a payment only when it touches one of their projects.
    const scope = projectScope(t, PURCHASE_READ);
    if (scope !== null && !allocs.some((a) => scope.includes(a.project.id))) throw notFound('Payment');
    const live = allocs.filter((a) => !a.reversed);
    const p = r.p;
    return {
      id: p.id,
      number: p.number,
      supplier: r.supplier,
      date: p.date,
      amount: p.amount,
      method: p.method,
      reference: p.reference,
      moneyAccount: r.account,
      attachment: await attachmentView(tx, this.storage, t.companyId, p.attachmentId),
      allocations: live.map((a) => ({ invoiceId: a.invoiceId, invoiceNumber: a.invoiceNumber, invoiceRef: a.invoiceRef, project: a.project, amount: a.amount, appliedLater: !!a.entryId })),
      unallocated: money(p.amount).minus(sumMoney(live.map((a) => a.amount))).toFixed(2),
      status: p.status,
      journalEntryId: p.journalEntryId,
      reversalEntryId: p.reversalEntryId,
      enteredBy: r.user?.id ? r.user : { id: p.enteredBy, name: 'Former user' },
      createdAt: p.createdAt.toISOString(),
    };
  }

  /** Checks allocations against the supplier's open invoices; returns them grouped by project for posting. */
  private async checkAllocations(tx: Tx, t: TenantContext, supplierId: string, allocations: { invoiceId: string; amount: string }[]) {
    const ids = [...new Set(allocations.map((a) => a.invoiceId))];
    if (ids.length !== allocations.length) throw new AppError(400, 'validation_failed', 'Each invoice once per payment', { allocations: ['Duplicate invoice'] });
    if (!ids.length) return [];
    const invs = await tx
      .select({ id: purchaseInvoice.id, number: purchaseInvoice.number, supplierId: purchaseInvoice.supplierId, projectId: purchaseInvoice.projectId, status: purchaseInvoice.status })
      .from(purchaseInvoice)
      .where(and(inArray(purchaseInvoice.id, ids), eq(purchaseInvoice.companyId, t.companyId)));
    const bal = await invoiceBalances(tx, ids);
    return allocations.map((a) => {
      const inv = invs.find((x) => x.id === a.invoiceId);
      if (!inv || inv.supplierId !== supplierId || inv.status !== 'posted' || !inScope(t, 'supplier_payment.create', inv.projectId)) {
        throw new AppError(400, 'validation_failed', 'Choose an open invoice of this supplier', { allocations: ['Unknown invoice'] });
      }
      const owed = bal.get(inv.id)!.outstanding;
      if (new Decimal(a.amount).gt(owed)) {
        throw new AppError(400, 'validation_failed', `Only ${owed.toFixed(2)} is still owed on ${inv.number}`, { allocations: ['More than owed'] });
      }
      return { ...a, projectId: inv.projectId };
    });
  }

  @Tenant('purchasing', PURCHASE_READ)
  @Get()
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(PaymentListQuery, query);
    return this.db.run(t, async (tx) => {
      const scope = projectScope(t, PURCHASE_READ);
      const touches = (projects: string[]) =>
        exists(
          tx
            .select({ x: sql`1` })
            .from(supplierPaymentAllocation)
            .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, supplierPaymentAllocation.invoiceId))
            .where(and(eq(supplierPaymentAllocation.paymentId, supplierPayment.id), inArray(purchaseInvoice.projectId, projects.length ? projects : [NONE]))),
        );
      const where: (SQL | undefined)[] = [eq(supplierPayment.companyId, t.companyId)];
      if (scope !== null) where.push(touches(scope));
      if (q.projectId) where.push(touches([q.projectId]));
      if (q.supplierId) where.push(eq(supplierPayment.supplierId, q.supplierId));
      if (q.from) where.push(gte(supplierPayment.date, q.from));
      if (q.to) where.push(lte(supplierPayment.date, q.to));
      if (q.q) where.push(or(ilike(supplierPayment.number, `%${q.q}%`), ilike(supplier.name, `%${q.q}%`), ilike(supplierPayment.reference, `%${q.q}%`)));
      const [total] = await tx.select({ n: count() }).from(supplierPayment).innerJoin(supplier, eq(supplier.id, supplierPayment.supplierId)).where(and(...where));
      const items = await tx
        .select({
          id: supplierPayment.id,
          number: supplierPayment.number,
          date: supplierPayment.date,
          amount: supplierPayment.amount,
          method: supplierPayment.method,
          reference: supplierPayment.reference,
          status: supplierPayment.status,
          supplier: { id: supplier.id, code: supplier.code, name: supplier.name },
        })
        .from(supplierPayment)
        .innerJoin(supplier, eq(supplier.id, supplierPayment.supplierId))
        .where(and(...where))
        .orderBy(desc(supplierPayment.date), desc(supplierPayment.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('purchasing', PURCHASE_READ)
  @Get(':id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.load(tx, t, id));
  }

  /**
   * Dr supplier payable for each invoice settled (with its project), Dr
   * supplier advances for the rest; Cr the paying company account.
   */
  @Tenant('purchasing', 'supplier_payment.create')
  @Post()
  async create(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(SupplierPaymentInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [s] = await tx.select({ id: supplier.id, name: supplier.name }).from(supplier).where(and(eq(supplier.id, input.supplierId), eq(supplier.companyId, t.companyId)));
      if (!s) throw notFound('Supplier');
      await lockParty(tx, 'supplier', s.id);
      const allocs = await this.checkAllocations(tx, t, s.id, input.allocations);
      const amount = money(input.amount);
      const allocated = sumMoney(allocs.map((a) => a.amount));
      if (allocated.gt(amount)) throw new AppError(400, 'validation_failed', 'Allocations are more than the payment', { allocations: ['Too much'] });
      const advance = amount.minus(allocated);
      // A user limited to assigned projects pays invoices on those projects only; an unallocated advance belongs to no project.
      if (advance.gt(0) && projectScope(t, 'supplier_payment.create') !== null) {
        throw new AppError(400, 'validation_failed', 'Allocate the whole payment to invoices on your projects', { allocations: ['Advance not allowed'] });
      }
      const acc = await resolveMoneyAccount(tx, t, input.moneyAccountId);
      await assertAttachmentUsable(tx, t, input.attachmentId);
      const number = await nextDocumentNumber(tx, t.companyId, 'supplier_payment');
      const byProject = new Map<string, Decimal>();
      for (const a of allocs) byProject.set(a.projectId, (byProject.get(a.projectId) ?? new Decimal(0)).plus(a.amount));
      const lines = [
        ...[...byProject].flatMap(([projectId, v]) => [
          { account: 'supplier_payable' as const, debit: v.toFixed(2), supplierId: s.id, projectId },
          { account: { id: acc.ledgerAccountId }, credit: v.toFixed(2), supplierId: s.id, projectId },
        ]),
        ...(advance.gt(0)
          ? [
              { account: 'supplier_advances' as const, debit: advance.toFixed(2), supplierId: s.id },
              { account: { id: acc.ledgerAccountId }, credit: advance.toFixed(2), supplierId: s.id },
            ]
          : []),
      ];
      const entryId = await this.posting.post(tx, t, { sourceType: 'supplier_payment', date: input.date, memo: `Supplier payment ${number} · ${s.name}`, idempotencyKey: idem, lines });
      const [p] = await tx
        .insert(supplierPayment)
        .values({
          companyId: t.companyId,
          number,
          supplierId: s.id,
          date: input.date,
          amount: amount.toFixed(2),
          method: input.method,
          reference: input.reference ?? null,
          moneyAccountId: acc.id,
          attachmentId: input.attachmentId ?? null,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: supplierPayment.id });
      if (allocs.length) await tx.insert(supplierPaymentAllocation).values(allocs.map((a) => ({ companyId: t.companyId, paymentId: p!.id, invoiceId: a.invoiceId, amount: a.amount })));
      for (const projectId of byProject.keys()) await this.projects.touch(tx, projectId);
      await audit(tx, t, 'supplier_payment.create', 'supplier_payment', p!.id, null, { number, amount: amount.toFixed(2), allocated: allocated.toFixed(2) });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: supplierPayment.id }).from(supplierPayment).where(eq(supplierPayment.journalEntryId, entryId));
      if (!r) throw notFound('Payment');
      return this.load(tx, t, r.id);
    });
  }

  /** Applies the advance part of a payment to invoices: Dr supplier payable / Cr supplier advances. */
  @Tenant('purchasing', 'supplier_payment.create')
  @Post(':id/apply')
  async apply(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(ApplyAdvanceInput, body);
    const idem = requireKey(key);
    const { replay } = await this.posting.once(t, idem, async (tx) => {
      const [row] = await tx.select().from(supplierPayment).where(and(eq(supplierPayment.id, id), eq(supplierPayment.companyId, t.companyId)));
      if (!row) throw notFound('Payment');
      await lockParty(tx, 'supplier', row.supplierId);
      const p = await this.load(tx, t, id);
      if (p.status !== 'posted') throw conflict('This payment has been reversed');
      const allocs = await this.checkAllocations(tx, t, row.supplierId, input.allocations);
      const total = sumMoney(allocs.map((a) => a.amount));
      if (total.gt(p.unallocated)) throw new AppError(400, 'validation_failed', `Only ${p.unallocated} of this payment is unapplied`, { allocations: ['Too much'] });
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'supplier_advance_applied',
        sourceId: id,
        date: input.date ?? new Date().toISOString().slice(0, 10),
        memo: `Advance from ${p.number} applied to invoices`,
        idempotencyKey: idem,
        lines: [
          ...allocs.map((a) => ({ account: 'supplier_payable' as const, debit: a.amount, supplierId: row.supplierId, projectId: a.projectId })),
          { account: 'supplier_advances', credit: total.toFixed(2), supplierId: row.supplierId },
        ],
      });
      await tx.insert(supplierPaymentAllocation).values(allocs.map((a) => ({ companyId: t.companyId, paymentId: id, invoiceId: a.invoiceId, amount: a.amount, journalEntryId: entryId })));
      await audit(tx, t, 'supplier_payment.apply', 'supplier_payment', id, null, input);
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.get(t, id);
  }

  @Tenant('purchasing', 'entry.reverse')
  @Post(':id/reverse')
  async reverse(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'supplier_payment', (tx) => this.load(tx, t, id));
    res.status(replay ? 200 : 201);
    return this.get(t, id);
  }

  @Tenant('purchasing', PURCHASE_READ)
  @Get(':id/document')
  async document(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const { p, brand } = await this.db.run(t, async (tx) => ({ p: await this.load(tx, t, id), brand: await this.documents.brand(tx, t.companyId) }));
    await this.documents.send(res, format, p.number, this.documents.supplierPayment(brand, p));
  }
}

