import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { IDEMPOTENCY_HEADER, type Purchase, PurchaseInput, PurchaseListQuery, PurchaseReturnInput, ReverseEntryInput } from '@seds/contracts';
import { appUser, material, moneyAccount, project, purchaseInvoice, purchaseLine, purchaseReturn, supplier, supplierPayment, supplierPaymentAllocation, type Tx, materialTransfer } from '@seds/db';
import { Decimal, money, sumMoney } from '@seds/domain';
import { and, asc, count, desc, eq, exists, gte, ilike, inArray, lte, or, type SQL, sql } from 'drizzle-orm';
import type { Response } from 'express';
import { assertAttachmentUsable, attachmentView } from '../attachments/attachments';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { assertInScope, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { resolveMoneyAccount } from '../finance/money-account';
import { lockParty, normalizeParty } from '../finance/party-balances';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey } from '../finance/reverse-hooks';
import { reverseRecord } from '../finance/reverse-record';
import { ProjectsService } from '../sales/projects.service';
import { StorageService } from '../storage/storage.service';
import { activeAllocation, invoiceBalances, lineQuantities } from './invoices';
import { PURCHASE_READ } from './suppliers.controller';

const NONE = '00000000-0000-0000-0000-000000000000';

ON_REVERSE.purchase = async (tx, entryId, reversalId, ctx) => {
  const [inv] = await tx.select().from(purchaseInvoice).where(eq(purchaseInvoice.journalEntryId, entryId));
  if (!inv) return;
  const [alloc] = await tx
    .select({ n: count() })
    .from(supplierPaymentAllocation)
    .innerJoin(supplierPayment, eq(supplierPayment.id, supplierPaymentAllocation.paymentId))
    .where(and(eq(supplierPaymentAllocation.invoiceId, inv.id), activeAllocation(tx)));
  const [ret] = await tx.select({ n: count() }).from(purchaseReturn).where(and(eq(purchaseReturn.invoiceId, inv.id), eq(purchaseReturn.status, 'posted')));
  const [trf] = await tx
    .select({ n: count() })
    .from(materialTransfer)
    .innerJoin(purchaseLine, eq(purchaseLine.id, materialTransfer.purchaseLineId))
    .where(and(eq(purchaseLine.invoiceId, inv.id), eq(materialTransfer.status, 'posted')));
  if (alloc!.n || ret!.n || trf!.n) {
    throw conflict('Payments, returns or transfers are recorded against this purchase. Reverse those first.');
  }
  await tx.update(purchaseInvoice).set({ status: 'reversed', reversalEntryId: reversalId }).where(eq(purchaseInvoice.id, inv.id));
  await normalizeParty(tx, ctx, 'supplier', inv.supplierId, null);
  await tx.update(project).set({ lastActivityAt: new Date() }).where(eq(project.id, inv.projectId));
};

ON_REVERSE.purchase_return = async (tx, entryId, reversalId, ctx) => {
  const [r] = await tx
    .update(purchaseReturn)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(purchaseReturn.journalEntryId, entryId))
    .returning({ invoiceId: purchaseReturn.invoiceId });
  if (!r) return;
  const [inv] = await tx.select({ supplierId: purchaseInvoice.supplierId }).from(purchaseInvoice).where(eq(purchaseInvoice.id, r.invoiceId));
  await normalizeParty(tx, ctx, 'supplier', inv!.supplierId, null);
};

/**
 * Material purchases delivered direct to a site (no warehouse), with partial
 * payment at purchase, returns against the original invoice line, and the
 * recorded quantities available to transfer.
 */
@Controller()
export class PurchasesController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly projects: ProjectsService,
    private readonly storage: StorageService,
  ) {}

  async load(tx: Tx, t: TenantContext, id: string): Promise<Purchase> {
    const [r] = await tx
      .select({
        i: purchaseInvoice,
        supplier: { id: supplier.id, code: supplier.code, name: supplier.name },
        project: { id: project.id, code: project.code, name: project.name },
        account: { id: moneyAccount.id, name: moneyAccount.name },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(purchaseInvoice)
      .innerJoin(supplier, eq(supplier.id, purchaseInvoice.supplierId))
      .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
      .leftJoin(moneyAccount, eq(moneyAccount.id, purchaseInvoice.moneyAccountId))
      .leftJoin(appUser, eq(appUser.id, purchaseInvoice.enteredBy))
      .where(and(eq(purchaseInvoice.id, id), eq(purchaseInvoice.companyId, t.companyId)));
    if (!r) throw notFound('Purchase');
    assertInScope(t, PURCHASE_READ, r.i.projectId, 'Purchase');
    const lines = await tx
      .select({ l: purchaseLine, material: { id: material.id, name: material.name } })
      .from(purchaseLine)
      .innerJoin(material, eq(material.id, purchaseLine.materialId))
      .where(eq(purchaseLine.invoiceId, id))
      .orderBy(asc(purchaseLine.sort));
    const returns = await tx
      .select({ r: purchaseReturn, material: material.name })
      .from(purchaseReturn)
      .innerJoin(purchaseLine, eq(purchaseLine.id, purchaseReturn.purchaseLineId))
      .innerJoin(material, eq(material.id, purchaseLine.materialId))
      .where(eq(purchaseReturn.invoiceId, id))
      .orderBy(asc(purchaseReturn.createdAt));
    const bal = (await invoiceBalances(tx, [id])).get(id)!;
    const i = r.i;
    return {
      id: i.id,
      number: i.number,
      supplier: r.supplier,
      project: r.project,
      date: i.date,
      invoiceRef: i.invoiceRef,
      lines: await Promise.all(
        lines.map(async ({ l, material: m }) => {
          const q = (await lineQuantities(tx, l.id))!;
          return { id: l.id, material: m, unit: l.unit, qty: l.qty, unitRate: l.unitRate, amount: l.amount, returnedQty: q.returned.toFixed(3), transferredOutQty: q.transferredOut.toFixed(3) };
        }),
      ),
      subtotal: i.subtotal,
      deliveryCharge: i.deliveryCharge,
      total: i.total,
      paidNow: i.paidNow,
      method: i.method,
      moneyAccount: r.account?.id ? r.account : null,
      allocated: bal.allocated.toFixed(2),
      returns: returns.map(({ r: x, material: m }) => ({ id: x.id, date: x.date, material: m, qty: x.qty, amount: x.amount, reason: x.reason, status: x.status })),
      returned: bal.returned.toFixed(2),
      outstanding: i.status === 'posted' ? bal.outstanding.toFixed(2) : '0.00',
      attachment: await attachmentView(tx, this.storage, t.companyId, i.attachmentId),
      status: i.status,
      journalEntryId: i.journalEntryId,
      reversalEntryId: i.reversalEntryId,
      enteredBy: r.user?.id ? r.user : { id: i.enteredBy, name: 'Former user' },
      createdAt: i.createdAt.toISOString(),
    };
  }

  @Tenant('purchasing', PURCHASE_READ)
  @Get('purchases')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(PurchaseListQuery, query);
    return this.db.run(t, async (tx) => {
      const scope = projectScope(t, PURCHASE_READ);
      const where: (SQL | undefined)[] = [eq(purchaseInvoice.companyId, t.companyId)];
      if (scope !== null) where.push(inArray(purchaseInvoice.projectId, scope.length ? scope : [NONE]));
      if (q.supplierId) where.push(eq(purchaseInvoice.supplierId, q.supplierId));
      if (q.projectId) where.push(eq(purchaseInvoice.projectId, q.projectId));
      if (q.from) where.push(gte(purchaseInvoice.date, q.from));
      if (q.to) where.push(lte(purchaseInvoice.date, q.to));
      if (q.payment === 'cash') where.push(sql`${purchaseInvoice.paidNow} = ${purchaseInvoice.total}`);
      if (q.payment === 'credit') where.push(sql`${purchaseInvoice.paidNow} < ${purchaseInvoice.total}`);
      if (q.materialId) where.push(exists(tx.select({ x: sql`1` }).from(purchaseLine).where(and(eq(purchaseLine.invoiceId, purchaseInvoice.id), eq(purchaseLine.materialId, q.materialId)))));
      if (q.q) where.push(or(ilike(purchaseInvoice.number, `%${q.q}%`), ilike(purchaseInvoice.invoiceRef, `%${q.q}%`), ilike(supplier.name, `%${q.q}%`), ilike(project.name, `%${q.q}%`)));
      const base = () =>
        tx
          .select({
            id: purchaseInvoice.id,
            number: purchaseInvoice.number,
            date: purchaseInvoice.date,
            invoiceRef: purchaseInvoice.invoiceRef,
            total: purchaseInvoice.total,
            paidNow: purchaseInvoice.paidNow,
            status: purchaseInvoice.status,
            supplier: { id: supplier.id, code: supplier.code, name: supplier.name },
            project: { id: project.id, code: project.code, name: project.name },
          })
          .from(purchaseInvoice)
          .innerJoin(supplier, eq(supplier.id, purchaseInvoice.supplierId))
          .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
          .where(and(...where))
          .orderBy(desc(purchaseInvoice.date), desc(purchaseInvoice.createdAt));
      const rows = q.outstanding ? await base() : await base().limit(q.limit).offset((q.page - 1) * q.limit);
      const bal = await invoiceBalances(tx, rows.map((r) => r.id));
      let items = rows.map((r) => ({ ...r, outstanding: r.status === 'posted' ? bal.get(r.id)!.outstanding.toFixed(2) : '0.00' }));
      let total = items.length;
      if (q.outstanding) {
        items = items.filter((r) => Number(r.outstanding) > 0);
        total = items.length;
        items = items.slice((q.page - 1) * q.limit, q.page * q.limit);
      } else {
        const [n] = await tx.select({ n: count() }).from(purchaseInvoice).innerJoin(supplier, eq(supplier.id, purchaseInvoice.supplierId)).innerJoin(project, eq(project.id, purchaseInvoice.projectId)).where(and(...where));
        total = n?.n ?? 0;
      }
      const totals = { total: sumMoney(items.map((r) => (r.status === 'posted' ? r.total : 0))).toFixed(2), outstanding: sumMoney(items.map((r) => r.outstanding)).toFixed(2) };
      return { items, total, page: q.page, limit: q.limit, totals };
    });
  }

  @Tenant('purchasing', PURCHASE_READ)
  @Get('purchases/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => this.load(tx, t, id));
  }

  /**
   * One supplier invoice: Dr project material cost / Cr supplier payable for
   * the total (materials + delivery). Anything paid at purchase is settled in
   * the same entry (Dr supplier payable / Cr company account).
   */
  @Tenant('purchasing', 'purchase.create')
  @Post('purchases')
  async create(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(PurchaseInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [s] = await tx.select({ id: supplier.id, name: supplier.name, status: supplier.status }).from(supplier).where(and(eq(supplier.id, input.supplierId), eq(supplier.companyId, t.companyId)));
      if (!s) throw notFound('Supplier');
      if (s.status !== 'active') throw conflict('This supplier is archived');
      const [p] = await tx.select({ id: project.id, code: project.code }).from(project).where(and(eq(project.id, input.projectId), eq(project.companyId, t.companyId)));
      if (!p) throw notFound('Project');
      assertInScope(t, 'purchase.create', p.id);
      const ids = [...new Set(input.lines.map((l) => l.materialId))];
      const mats = ids.length ? await tx.select({ id: material.id }).from(material).where(and(inArray(material.id, ids), eq(material.companyId, t.companyId))) : [];
      if (mats.length !== ids.length) throw new AppError(400, 'validation_failed', 'Choose a material from the list', { lines: ['Unknown material'] });
      const amounts = input.lines.map((l) => money(new Decimal(l.qty).times(l.unitRate)));
      if (amounts.some((a) => a.lte(0))) throw new AppError(400, 'validation_failed', 'Each line needs a value above zero', { lines: ['Too small'] });
      const subtotal = sumMoney(amounts);
      const total = subtotal.plus(input.deliveryCharge);
      const paidNow = money(input.paidNow);
      if (total.lte(0)) throw new AppError(400, 'validation_failed', 'The purchase total must be more than zero', { lines: ['Empty'] });
      if (paidNow.gt(total)) throw new AppError(400, 'validation_failed', 'Paid now is more than the purchase total', { paidNow: ['More than the total'] });
      const acc = paidNow.gt(0) ? await resolveMoneyAccount(tx, t, input.moneyAccountId) : null;
      await assertAttachmentUsable(tx, t, input.attachmentId);
      const number = await nextDocumentNumber(tx, t.companyId, 'purchase');
      const dims = { supplierId: s.id, projectId: p.id };
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'purchase',
        date: input.date,
        memo: `Purchase ${number} · ${s.name} · ${p.code}${input.invoiceRef ? ` · Inv. ${input.invoiceRef}` : ''}`,
        idempotencyKey: idem,
        lines: [
          { account: 'project_material_cost', debit: total.toFixed(2), ...dims },
          { account: 'supplier_payable', credit: total.toFixed(2), ...dims },
          ...(acc
            ? [
                { account: 'supplier_payable' as const, debit: paidNow.toFixed(2), ...dims },
                { account: { id: acc.ledgerAccountId }, credit: paidNow.toFixed(2), ...dims },
              ]
            : []),
        ],
      });
      const [inv] = await tx
        .insert(purchaseInvoice)
        .values({
          companyId: t.companyId,
          number,
          supplierId: s.id,
          projectId: p.id,
          date: input.date,
          invoiceRef: input.invoiceRef ?? null,
          deliveryCharge: money(input.deliveryCharge).toFixed(2),
          subtotal: subtotal.toFixed(2),
          total: total.toFixed(2),
          paidNow: paidNow.toFixed(2),
          method: paidNow.gt(0) ? (input.method ?? null) : null,
          moneyAccountId: acc?.id ?? null,
          attachmentId: input.attachmentId ?? null,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: purchaseInvoice.id });
      if (input.lines.length) {
        await tx.insert(purchaseLine).values(
          input.lines.map((l, i) => ({ companyId: t.companyId, invoiceId: inv!.id, materialId: l.materialId, unit: l.unit, qty: l.qty, unitRate: l.unitRate, amount: amounts[i]!.toFixed(2), sort: i })),
        );
      }
      await this.projects.touch(tx, p.id);
      await audit(tx, t, 'purchase.create', 'purchase_invoice', inv!.id, null, { number, total: total.toFixed(2), paidNow: paidNow.toFixed(2) });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ id: purchaseInvoice.id }).from(purchaseInvoice).where(eq(purchaseInvoice.journalEntryId, entryId));
      if (!r) throw notFound('Purchase');
      return this.load(tx, t, r.id);
    });
  }

  @Tenant('purchasing', 'entry.reverse')
  @Post('purchases/:id/reverse')
  async reverse(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'purchase', (tx) => this.load(tx, t, id));
    res.status(replay ? 200 : 201);
    return this.get(t, id);
  }

  /**
   * Return or credit note against an original invoice line, from the project
   * that bought it: Cr project material cost; Dr supplier payable up to what
   * is still owed on the invoice, the rest Dr supplier advances.
   */
  @Tenant('purchasing', 'purchase.create')
  @Post('purchase-returns')
  async createReturn(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(PurchaseReturnInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const [l] = await tx
        .select({ line: purchaseLine, inv: purchaseInvoice, materialName: material.name })
        .from(purchaseLine)
        .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseLine.invoiceId))
        .innerJoin(material, eq(material.id, purchaseLine.materialId))
        .where(and(eq(purchaseLine.id, input.purchaseLineId), eq(purchaseLine.companyId, t.companyId)));
      if (!l) throw notFound('Purchase line');
      assertInScope(t, 'purchase.create', l.inv.projectId, 'Purchase line');
      if (l.inv.status !== 'posted') throw conflict('This purchase has been reversed');
      await lockParty(tx, 'supplier', l.inv.supplierId);
      await lockParty(tx, 'purchase_line', l.line.id);
      const q = (await lineQuantities(tx, l.line.id))!;
      const avail = q.available(l.inv.projectId);
      if (new Decimal(input.qty).gt(avail)) {
        throw new AppError(400, 'validation_failed', `Only ${avail.toFixed(3).replace(/\.?0+$/, '')} ${l.line.unit} of this line is recorded on the project`, { qty: ['More than recorded'] });
      }
      const amount = money(new Decimal(input.qty).times(l.line.unitRate));
      const owed = (await invoiceBalances(tx, [l.inv.id])).get(l.inv.id)!.outstanding;
      const toPayable = Decimal.min(owed, amount);
      const toAdvance = amount.minus(toPayable);
      const dims = { supplierId: l.inv.supplierId, projectId: l.inv.projectId };
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'purchase_return',
        sourceId: l.inv.id,
        date: input.date,
        memo: `Return against ${l.inv.number} · ${input.qty} ${l.line.unit} ${l.materialName}`,
        idempotencyKey: idem,
        lines: [
          ...(toPayable.gt(0) ? [{ account: 'supplier_payable' as const, debit: toPayable.toFixed(2), ...dims }] : []),
          ...(toAdvance.gt(0) ? [{ account: 'supplier_advances' as const, debit: toAdvance.toFixed(2), supplierId: l.inv.supplierId }] : []),
          { account: 'project_material_cost', credit: amount.toFixed(2), ...dims },
        ],
      });
      const [r] = await tx
        .insert(purchaseReturn)
        .values({ companyId: t.companyId, invoiceId: l.inv.id, purchaseLineId: l.line.id, date: input.date, qty: input.qty, amount: amount.toFixed(2), reason: input.reason, journalEntryId: entryId, idempotencyKey: idem, enteredBy: t.userId })
        .returning({ id: purchaseReturn.id });
      await this.projects.touch(tx, l.inv.projectId);
      await audit(tx, t, 'purchase_return.create', 'purchase_return', r!.id, null, { invoice: l.inv.number, qty: input.qty, amount: amount.toFixed(2) });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [r] = await tx.select({ invoiceId: purchaseReturn.invoiceId }).from(purchaseReturn).where(eq(purchaseReturn.journalEntryId, entryId));
      if (!r) throw notFound('Return');
      return this.load(tx, t, r.invoiceId);
    });
  }

  @Tenant('purchasing', 'entry.reverse')
  @Post('purchase-returns/:id/reverse')
  async reverseReturn(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    let invoiceId = '';
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'purchase_return', async (tx) => {
      const [r] = await tx.select().from(purchaseReturn).where(and(eq(purchaseReturn.id, id), eq(purchaseReturn.companyId, t.companyId)));
      if (!r) throw notFound('Return');
      await this.load(tx, t, r.invoiceId);
      invoiceId = r.invoiceId;
      return r;
    });
    res.status(replay ? 200 : 201);
    if (!invoiceId) {
      invoiceId = await this.db.run(t, async (tx) => (await tx.select({ id: purchaseReturn.invoiceId }).from(purchaseReturn).where(eq(purchaseReturn.id, id)))[0]!.id);
    }
    return this.get(t, invoiceId);
  }
}
