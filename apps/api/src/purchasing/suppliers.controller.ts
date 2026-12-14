import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { type CatalogItem, CatalogItemInput, ListQuery, type MaterialPrice, type Supplier, SupplierInput, type SupplierStatement, UpdateSupplierInput } from '@seds/contracts';
import { material, project, purchaseInvoice, purchaseLine, purchaseReturn, supplier, supplierPayment, supplierPaymentAllocation, type Tx } from '@seds/db';
import { Decimal } from '@seds/domain';
import type { PermissionKey } from '@seds/permissions';
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { conflict, notFound, parse, pgCode } from '../common/errors';
import { holds, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { dimensionTotals, groupBalances, supplierBalance } from '../finance/party-balances';
import { nextDocumentNumber } from '../finance/posting.service';
import { activeAllocation, invoiceBalances } from './invoices';

const NONE = '00000000-0000-0000-0000-000000000000';
/** Who may read purchases and supplier payments. */
export const PURCHASE_READ: PermissionKey[] = ['purchase.create', 'supplier_payment.create', 'transfer.create', 'party.read_balance', 'ledger.read', 'dashboard.project'];

const SupplierListQuery = ListQuery.extend({ status: z.enum(['active', 'archived', 'all']).default('active'), kind: z.enum(['material', 'transport', 'other']).optional() });
const StatementQuery = z.object({ from: z.iso.date().optional(), to: z.iso.date().optional() });
const PriceQuery = z.object({ supplierId: z.uuid().optional(), projectId: z.uuid().optional(), from: z.iso.date().optional(), to: z.iso.date().optional() });

/** Suppliers, the material catalogue, supplier statements and price history. */
@Controller()
export class SuppliersController {
  constructor(
    private readonly db: TenantDb,
    private readonly documents: DocumentsService,
  ) {}

  // ---------------------------------------------------------------- materials

  @Tenant('purchasing', 'party.read_minimal')
  @Get('materials')
  materials(@TenantCtx() t: TenantContext): Promise<CatalogItem[]> {
    return this.db.run(t, (tx) => tx.select({ id: material.id, name: material.name, defaultUnit: material.defaultUnit, status: material.status }).from(material).where(eq(material.companyId, t.companyId)).orderBy(asc(material.name)));
  }

  @Tenant('purchasing', ['supplier.manage', 'purchase.create'])
  @Post('materials')
  createMaterial(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(CatalogItemInput, body);
    return this.db.run(t, async (tx) => {
      try {
        const [row] = await tx.insert(material).values({ companyId: t.companyId, name: input.name, defaultUnit: input.defaultUnit }).returning();
        await audit(tx, t, 'material.create', 'material', row!.id, null, input);
        return row;
      } catch (e) {
        if (pgCode(e).code === '23505') throw conflict('A material with this name already exists');
        throw e;
      }
    });
  }

  @Tenant('purchasing', 'supplier.manage')
  @Patch('materials/:id')
  updateMaterial(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(CatalogItemInput.partial(), body);
    return this.db.run(t, async (tx) => {
      const [row] = await tx.update(material).set(input).where(and(eq(material.id, id), eq(material.companyId, t.companyId))).returning();
      if (!row) throw notFound('Material');
      await audit(tx, t, 'material.update', 'material', id, null, input);
      return row;
    });
  }

  /** Material price history: every purchase line of a material, newest first. */
  @Tenant('purchasing', PURCHASE_READ)
  @Get('materials/:id/prices')
  prices(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown): Promise<MaterialPrice[]> {
    const q = parse(PriceQuery, query);
    return this.db.run(t, async (tx) => {
      const scope = projectScope(t, PURCHASE_READ);
      const where: (SQL | undefined)[] = [eq(purchaseLine.companyId, t.companyId), eq(purchaseLine.materialId, id), eq(purchaseInvoice.status, 'posted')];
      if (scope !== null) where.push(inArray(purchaseInvoice.projectId, scope.length ? scope : [NONE]));
      if (q.supplierId) where.push(eq(purchaseInvoice.supplierId, q.supplierId));
      if (q.projectId) where.push(eq(purchaseInvoice.projectId, q.projectId));
      if (q.from) where.push(gte(purchaseInvoice.date, q.from));
      if (q.to) where.push(lte(purchaseInvoice.date, q.to));
      return tx
        .select({
          date: purchaseInvoice.date,
          supplier: { id: supplier.id, code: supplier.code, name: supplier.name },
          project: { id: project.id, code: project.code, name: project.name },
          purchaseId: purchaseInvoice.id,
          purchaseNumber: purchaseInvoice.number,
          unit: purchaseLine.unit,
          qty: purchaseLine.qty,
          unitRate: purchaseLine.unitRate,
        })
        .from(purchaseLine)
        .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseLine.invoiceId))
        .innerJoin(supplier, eq(supplier.id, purchaseInvoice.supplierId))
        .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
        .where(and(...where))
        .orderBy(desc(purchaseInvoice.date), desc(purchaseInvoice.createdAt))
        .limit(200);
    });
  }

  // ---------------------------------------------------------------- suppliers

  private async suppliers(tx: Tx, t: TenantContext, where: SQL[], page?: { limit: number; offset: number }): Promise<Supplier[]> {
    const q = tx.select().from(supplier).where(and(eq(supplier.companyId, t.companyId), ...where)).orderBy(asc(supplier.name));
    const rows = page ? await q.limit(page.limit).offset(page.offset) : await q;
    const show = holds(t, 'party.read_balance');
    const balances =
      show && rows.length
        ? groupBalances(
            (await dimensionTotals(tx, t.companyId, 'supplier', { projectIds: projectScope(t, 'party.read_balance') })).filter((r) => rows.some((s) => s.id === r.partyId)),
            (r) => r.partyId,
            supplierBalance,
          )
        : new Map();
    const zero = { purchases: '0.00', returns: '0.00', paid: '0.00', outstanding: '0.00', advance: '0.00', balance: '0.00' };
    return rows.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      kind: s.kind,
      phone: s.phone,
      address: s.address,
      bankDetails: s.bankDetails,
      status: s.status,
      createdAt: s.createdAt.toISOString(),
      balance: show ? (balances.get(s.id) ?? zero) : null,
    }));
  }

  @Tenant('purchasing', 'party.read_minimal')
  @Get('suppliers')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(SupplierListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: SQL[] = [];
      if (q.status !== 'all') where.push(eq(supplier.status, q.status));
      if (q.kind) where.push(eq(supplier.kind, q.kind));
      if (q.q) where.push(or(ilike(supplier.name, `%${q.q}%`), ilike(supplier.code, `%${q.q}%`), ilike(supplier.phone, `%${q.q}%`))!);
      const [total] = await tx.select({ n: count() }).from(supplier).where(and(eq(supplier.companyId, t.companyId), ...where));
      const items = await this.suppliers(tx, t, where, { limit: q.limit, offset: (q.page - 1) * q.limit });
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('purchasing', 'party.read_minimal')
  @Get('suppliers/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const [s] = await this.suppliers(tx, t, [eq(supplier.id, id)]);
      if (!s) throw notFound('Supplier');
      return s;
    });
  }

  @Tenant('purchasing', ['supplier.manage', 'purchase.create'])
  @Post('suppliers')
  create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(SupplierInput, body);
    return this.db.run(t, async (tx) => {
      const code = await nextDocumentNumber(tx, t.companyId, 'supplier');
      const [row] = await tx.insert(supplier).values({ ...input, companyId: t.companyId, code, createdBy: t.userId }).returning({ id: supplier.id });
      await audit(tx, t, 'supplier.create', 'supplier', row!.id, null, { code, name: input.name });
      return (await this.suppliers(tx, t, [eq(supplier.id, row!.id)]))[0];
    });
  }

  @Tenant('purchasing', 'supplier.manage')
  @Patch('suppliers/:id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(UpdateSupplierInput, body);
    return this.db.run(t, async (tx) => {
      const [before] = await tx.select().from(supplier).where(and(eq(supplier.id, id), eq(supplier.companyId, t.companyId)));
      if (!before) throw notFound('Supplier');
      await tx.update(supplier).set({ ...input, updatedAt: new Date() }).where(eq(supplier.id, id));
      await audit(tx, t, 'supplier.update', 'supplier', id, before, input);
      return (await this.suppliers(tx, t, [eq(supplier.id, id)]))[0];
    });
  }

  /** Supplier purchase and payment statement with a running balance, and the invoices still open. */
  async statement(tx: Tx, t: TenantContext, id: string, from?: string, to?: string): Promise<SupplierStatement> {
    const [s] = await tx.select().from(supplier).where(and(eq(supplier.id, id), eq(supplier.companyId, t.companyId)));
    if (!s) throw notFound('Supplier');
    const scope = projectScope(t, 'party.read_balance');
    const inScope = (col: typeof purchaseInvoice.projectId) => (scope === null ? undefined : inArray(col, scope.length ? scope : [NONE]));
    const projectRef = { id: project.id, code: project.code, name: project.name };

    const invoices = await tx
      .select({ i: purchaseInvoice, project: projectRef })
      .from(purchaseInvoice)
      .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
      .where(and(eq(purchaseInvoice.supplierId, id), eq(purchaseInvoice.status, 'posted'), inScope(purchaseInvoice.projectId)));
    const returns = await tx
      .select({ r: purchaseReturn, invoiceNumber: purchaseInvoice.number, project: projectRef })
      .from(purchaseReturn)
      .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseReturn.invoiceId))
      .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
      .where(and(eq(purchaseInvoice.supplierId, id), eq(purchaseReturn.status, 'posted'), inScope(purchaseInvoice.projectId)));
    type Row = SupplierStatement['rows'][number];
    const rows: Omit<Row, 'balance'>[] = [];
    for (const { i, project: p } of invoices) {
      rows.push({ date: i.date, kind: 'purchase', reference: i.number, project: p, description: i.invoiceRef ? `Invoice ${i.invoiceRef}` : 'Purchase', debit: '0.00', credit: i.total });
      if (Number(i.paidNow) > 0) rows.push({ date: i.date, kind: 'paid_at_purchase', reference: i.number, project: p, description: 'Paid at purchase', debit: i.paidNow, credit: '0.00' });
    }
    for (const { r, invoiceNumber, project: p } of returns) {
      rows.push({ date: r.date, kind: 'return', reference: invoiceNumber, project: p, description: `Return: ${r.reason}`, debit: r.amount, credit: '0.00' });
    }
    if (scope === null) {
      const pays = await tx.select().from(supplierPayment).where(and(eq(supplierPayment.supplierId, id), eq(supplierPayment.status, 'posted')));
      for (const p of pays) rows.push({ date: p.date, kind: 'payment', reference: p.number, project: null, description: p.reference ? `Payment · Ref. ${p.reference}` : 'Payment', debit: p.amount, credit: '0.00' });
    } else {
      // A project-scoped user sees only the parts of payments applied to invoices on their projects.
      const allocs = await tx
        .select({ date: supplierPayment.date, number: supplierPayment.number, amount: supplierPaymentAllocation.amount, project: projectRef })
        .from(supplierPaymentAllocation)
        .innerJoin(supplierPayment, eq(supplierPayment.id, supplierPaymentAllocation.paymentId))
        .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, supplierPaymentAllocation.invoiceId))
        .innerJoin(project, eq(project.id, purchaseInvoice.projectId))
        .where(and(eq(supplierPayment.supplierId, id), activeAllocation(tx), inScope(purchaseInvoice.projectId)));
      for (const a of allocs) rows.push({ date: a.date, kind: 'payment', reference: a.number, project: a.project, description: 'Payment applied', debit: a.amount, credit: '0.00' });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'purchase' ? -1 : 1));
    let running = new Decimal(0);
    const all = rows.map((r) => {
      running = running.plus(r.credit).minus(r.debit);
      return { ...r, balance: running.toFixed(2) };
    });
    const visible = all.filter((r) => (!from || r.date >= from) && (!to || r.date <= to));
    const bal = await invoiceBalances(tx, invoices.map((x) => x.i.id));
    const totals = supplierBalance(await dimensionTotals(tx, t.companyId, 'supplier', { partyId: id, projectIds: scope }));
    return {
      supplier: { id: s.id, code: s.code, name: s.name, phone: s.phone, address: s.address },
      from: from ?? null,
      to: to ?? null,
      rows: visible,
      balance: totals,
      openInvoices: invoices
        .filter((x) => bal.get(x.i.id)!.outstanding.gt(0))
        .sort((a, b) => a.i.date.localeCompare(b.i.date))
        .map(({ i, project: p }) => ({ id: i.id, number: i.number, invoiceRef: i.invoiceRef, date: i.date, project: p, total: i.total, outstanding: bal.get(i.id)!.outstanding.toFixed(2) })),
    };
  }

  @Tenant('purchasing', 'party.read_balance')
  @Get('suppliers/:id/statement')
  getStatement(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown) {
    const q = parse(StatementQuery, query);
    return this.db.run(t, (tx) => this.statement(tx, t, id, q.from, q.to));
  }

  @Tenant('purchasing', 'party.read_balance')
  @Get('suppliers/:id/statement/document')
  async statementDocument(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query() query: unknown, @Query('format') format: string | undefined, @Res() res: Response) {
    const q = parse(StatementQuery.extend({ format: z.string().optional() }), query);
    const { s, brand } = await this.db.run(t, async (tx) => ({ s: await this.statement(tx, t, id, q.from, q.to), brand: await this.documents.brand(tx, t.companyId) }));
    await this.documents.send(res, format, `${s.supplier.code}-statement`, this.documents.supplierStatement(brand, s));
  }
}
