import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import { ListQuery, type Quotation, QuotationInput, QuotationStatus } from '@seds/contracts';
import { companyProfile, contract, customer, type PaymentRow, quotation, quotationLine, quoteTemplate, type Tx } from '@seds/db';
import { Decimal, money, scheduleAmounts } from '@seds/domain';
import { and, asc, count, desc, eq, ilike, ne, or, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { TenantDb } from '../db/db.module';
import { DocumentsService } from '../documents/documents.service';
import { nextDocumentNumber } from '../finance/posting.service';
import { isAreaType, quotationRows, value } from './value';

const QuotationListQuery = ListQuery.extend({
  status: QuotationStatus.optional(),
  customerId: z.uuid().optional(),
  /** Include superseded versions. */
  all: z.enum(['true', 'false']).optional(),
});

type QInput = z.output<typeof QuotationInput>;

/**
 * Quotations: draft, send (as a PDF the staff share), accept or decline.
 * A revision is a new row pointing at the version it replaces, so history is kept.
 */
@Controller('quotations')
export class QuotationsController {
  constructor(
    private readonly db: TenantDb,
    private readonly documents: DocumentsService,
  ) {}

  static async load(tx: Tx, companyId: string, id: string): Promise<Quotation> {
    const [row] = await tx
      .select({
        q: quotation,
        c: { id: customer.id, code: customer.code, name: customer.name, relation: customer.relation, cnic: customer.cnic, address: customer.address },
      })
      .from(quotation)
      .innerJoin(customer, eq(customer.id, quotation.customerId))
      .where(and(eq(quotation.id, id), eq(quotation.companyId, companyId)));
    if (!row) throw notFound('Quotation');
    const { q } = row;
    const lines = await tx.select().from(quotationLine).where(eq(quotationLine.quotationId, id)).orderBy(asc(quotationLine.sort));
    const versions = await tx
      .select({ id: quotation.id, version: quotation.version, status: quotation.status, total: quotation.total })
      .from(quotation)
      .where(and(eq(quotation.companyId, companyId), eq(quotation.number, q.number)))
      .orderBy(asc(quotation.version));
    const [linked] = await tx.select({ projectId: contract.projectId }).from(contract).where(eq(contract.quotationId, id));
    return {
      id: q.id,
      number: q.number,
      version: q.version,
      supersedesId: q.supersedesId,
      customer: row.c,
      location: q.location,
      contractType: q.contractType,
      coveredArea: q.coveredArea,
      rate: q.rate,
      baseValue: q.baseValue,
      extrasValue: q.extrasValue,
      discount: q.discount,
      total: q.total,
      validUntil: q.validUntil,
      terms: q.terms,
      baseDescription: q.baseDescription,
      sections: q.sections.map((x) => ({ heading: x.heading, body: x.body, level: x.level ?? 1, style: x.style ?? 'paragraph' })),
      paymentSchedule: QuotationsController.schedule(q),
      scheduleBy: q.paymentSchedule.length > 0 && q.paymentSchedule.every((m) => m.amount) ? 'amount' : 'percent',
      templateId: q.templateId,
      floors: q.floors.map((f) => {
        const rate = f.rate ?? q.rate;
        return { description: f.description, area: f.area, rate: f.rate ?? null, amount: rate ? money(new Decimal(f.area).times(rate)).toFixed(2) : '0.00' };
      }),
      documentKind: q.documentKind,
      documentTitle: q.documentTitle,
      includedInRate: q.includedInRate,
      extraItems: q.extraItems,
      status: q.status,
      sentAt: q.sentAt?.toISOString() ?? null,
      decidedAt: q.decidedAt?.toISOString() ?? null,
      createdAt: q.createdAt.toISOString(),
      lines: lines.map((l) => ({ id: l.id, description: l.description, calcType: l.calcType, qty: l.qty, rate: l.rate, amount: l.amount, unit: l.unit, details: l.details })),
      projectId: linked?.projectId ?? null,
      versions,
    };
  }

  /** What the schedule is a share of: the main work value, or the total when the work is priced by item lines only. */
  static basis(q: { baseValue: string; total: string }) {
    return Number(q.baseValue) > 0 ? q.baseValue : q.total;
  }

  /** Milestones with both percent and amount filled in, whichever one was entered. */
  static schedule(q: { baseValue: string; total: string; paymentSchedule: PaymentRow[] }) {
    const basis = QuotationsController.basis(q);
    const rows = q.paymentSchedule;
    const days = (m: PaymentRow) => m.days ?? null;
    if (rows.length && rows.every((m) => m.amount)) {
      const b = new Decimal(basis);
      return rows.map((m) => ({
        milestone: m.milestone,
        percent: b.gt(0) ? new Decimal(m.amount!).times(100).dividedBy(b).toDecimalPlaces(2).toFixed(2) : '0.00',
        amount: money(m.amount!).toFixed(2),
        days: days(m),
      }));
    }
    const amounts = scheduleAmounts(basis, rows.map((m) => m.percent ?? '0'));
    return rows.map((m, i) => ({ milestone: m.milestone, percent: m.percent ?? '0', amount: amounts[i]!.toFixed(2), days: days(m) }));
  }

  /** Fixed-amount milestones must add up to the value they are paid against. */
  private static checkAmounts(rows: QInput['paymentSchedule'], basis: Decimal) {
    if (!rows.length || !rows[0]!.amount) return;
    const sum = rows.reduce((a, r) => a.plus(r.amount ?? 0), new Decimal(0));
    if (!money(sum).eq(money(basis))) {
      const msg = `Milestone amounts add up to ${money(sum).toFixed(2)} but the value is ${money(basis).toFixed(2)}`;
      throw new AppError(400, 'validation_failed', msg, { paymentSchedule: [msg] });
    }
  }

  private async assertTemplate(tx: Tx, companyId: string, id: string | null | undefined) {
    if (!id) return;
    const [x] = await tx.select({ id: quoteTemplate.id }).from(quoteTemplate).where(and(eq(quoteTemplate.id, id), eq(quoteTemplate.companyId, companyId)));
    if (!x) throw new AppError(400, 'validation_failed', 'Unknown template', { templateId: ['Unknown template'] });
  }

  private async assertCustomer(tx: Tx, companyId: string, id: string) {
    const [c] = await tx.select({ id: customer.id }).from(customer).where(and(eq(customer.id, id), eq(customer.companyId, companyId)));
    if (!c) throw new AppError(400, 'validation_failed', 'Choose a customer', { customerId: ['Unknown customer'] });
  }

  /** Computes and writes the value fields and lines of a quotation. */
  private async writeValue(tx: Tx, companyId: string, id: string, input: QInput) {
    const area = isAreaType(input.contractType);
    const floors = area ? input.floors : [];
    const v = value({ ...input, floors });
    QuotationsController.checkAmounts(input.paymentSchedule, v.base.gt(0) ? v.base : v.total);
    await tx
      .update(quotation)
      .set({
        customerId: input.customerId,
        location: input.location,
        contractType: input.contractType,
        coveredArea: v.coveredArea ? v.coveredArea.toString() : (input.coveredArea ?? null),
        rate: area ? (input.rate ?? null) : null,
        baseValue: v.base.toFixed(2),
        extrasValue: v.extras.toFixed(2),
        discount: v.discount.toFixed(2),
        total: v.total.toFixed(2),
        validUntil: input.validUntil ?? null,
        terms: input.terms ?? null,
        baseDescription: input.baseDescription ?? null,
        sections: input.sections,
        paymentSchedule: input.paymentSchedule,
        templateId: input.templateId ?? null,
        floors: floors.map((f) => ({ description: f.description, area: f.area, rate: f.rate ?? null })),
        documentKind: input.documentKind,
        documentTitle: input.documentTitle ?? null,
        includedInRate: input.includedInRate ?? null,
        extraItems: input.extraItems ?? null,
        updatedAt: new Date(),
      })
      .where(eq(quotation.id, id));
    await tx.delete(quotationLine).where(eq(quotationLine.quotationId, id));
    if (input.services.length) {
      await tx.insert(quotationLine).values(quotationRows(input.services, v.services).map((r) => ({ ...r, companyId, quotationId: id })));
    }
  }

  @Tenant('sales', 'quotation.create')
  @Get()
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(QuotationListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: SQL[] = [eq(quotation.companyId, t.companyId)];
      if (q.all !== 'true') where.push(ne(quotation.status, 'superseded'));
      if (q.status) where.push(eq(quotation.status, q.status));
      if (q.customerId) where.push(eq(quotation.customerId, q.customerId));
      if (q.q) where.push(or(ilike(quotation.number, `%${q.q}%`), ilike(customer.name, `%${q.q}%`), ilike(quotation.location, `%${q.q}%`))!);
      const [total] = await tx.select({ n: count() }).from(quotation).innerJoin(customer, eq(customer.id, quotation.customerId)).where(and(...where));
      const rows = await tx
        .select({
          id: quotation.id,
          number: quotation.number,
          version: quotation.version,
          customer: { id: customer.id, code: customer.code, name: customer.name },
          location: quotation.location,
          contractType: quotation.contractType,
          total: quotation.total,
          status: quotation.status,
          createdAt: quotation.createdAt,
          projectId: contract.projectId,
        })
        .from(quotation)
        .innerJoin(customer, eq(customer.id, quotation.customerId))
        .leftJoin(contract, eq(contract.quotationId, quotation.id))
        .where(and(...where))
        .orderBy(desc(quotation.createdAt))
        .limit(q.limit)
        .offset((q.page - 1) * q.limit);
      return { items: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })), total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('sales', 'quotation.create')
  @Get(':id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, (tx) => QuotationsController.load(tx, t.companyId, id));
  }

  @Tenant('sales', 'quotation.create')
  @Post()
  create(@TenantCtx() t: TenantContext, @Body() body: unknown) {
    const input = parse(QuotationInput, body);
    return this.db.run(t, async (tx) => {
      await this.assertCustomer(tx, t.companyId, input.customerId);
      await this.assertTemplate(tx, t.companyId, input.templateId);
      let terms = input.terms;
      if (terms === undefined) {
        const [p] = await tx.select({ terms: companyProfile.quotationTerms }).from(companyProfile).where(eq(companyProfile.companyId, t.companyId));
        terms = p?.terms ?? null;
      }
      const v = value({ ...input, floors: isAreaType(input.contractType) ? input.floors : [] });
      const number = await nextDocumentNumber(tx, t.companyId, 'quotation');
      const [row] = await tx
        .insert(quotation)
        .values({
          companyId: t.companyId,
          number,
          customerId: input.customerId,
          location: input.location,
          contractType: input.contractType,
          baseValue: v.base.toFixed(2),
          total: v.total.toFixed(2),
          createdBy: t.userId,
        })
        .returning({ id: quotation.id });
      await this.writeValue(tx, t.companyId, row!.id, { ...input, terms });
      const q = await QuotationsController.load(tx, t.companyId, row!.id);
      await audit(tx, t, 'quotation.create', 'quotation', q.id, null, { number, total: q.total });
      return q;
    });
  }

  @Tenant('sales', 'quotation.create')
  @Patch(':id')
  update(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const input = parse(QuotationInput, body);
    return this.db.run(t, async (tx) => {
      const before = await QuotationsController.load(tx, t.companyId, id);
      if (before.status !== 'draft') throw conflict('Only a draft can be edited. Revise the quotation to change it.');
      await this.assertCustomer(tx, t.companyId, input.customerId);
      await this.assertTemplate(tx, t.companyId, input.templateId);
      await this.writeValue(tx, t.companyId, id, input);
      const after = await QuotationsController.load(tx, t.companyId, id);
      await audit(tx, t, 'quotation.update', 'quotation', id, { total: before.total }, { total: after.total });
      return after;
    });
  }

  /** New draft version copying this one; the earlier version stays on record as superseded. */
  @Tenant('sales', 'quotation.create')
  @Post(':id/revise')
  revise(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const [q] = await tx.select().from(quotation).where(and(eq(quotation.id, id), eq(quotation.companyId, t.companyId))).for('update');
      if (!q) throw notFound('Quotation');
      if (q.status === 'superseded') throw conflict('A newer version of this quotation exists');
      if (q.status === 'accepted') throw conflict('An accepted quotation cannot be revised; record a contract variation instead');
      await tx.update(quotation).set({ status: 'superseded', updatedAt: new Date() }).where(eq(quotation.id, id));
      const { id: _id, createdAt: _c, updatedAt: _u, sentAt: _s, decidedAt: _d, status: _st, ...copy } = q;
      const [row] = await tx
        .insert(quotation)
        .values({ ...copy, version: q.version + 1, supersedesId: q.id, status: 'draft', createdBy: t.userId })
        .returning({ id: quotation.id });
      const lines = await tx.select().from(quotationLine).where(eq(quotationLine.quotationId, id));
      if (lines.length) {
        await tx.insert(quotationLine).values(lines.map(({ id: _l, ...l }) => ({ ...l, quotationId: row!.id })));
      }
      await audit(tx, t, 'quotation.revise', 'quotation', row!.id, { id, version: q.version }, { version: q.version + 1 });
      return QuotationsController.load(tx, t.companyId, row!.id);
    });
  }

  private transition(t: TenantContext, id: string, from: Quotation['status'][], to: 'sent' | 'accepted' | 'declined') {
    return this.db.run(t, async (tx) => {
      const [q] = await tx.select().from(quotation).where(and(eq(quotation.id, id), eq(quotation.companyId, t.companyId))).for('update');
      if (!q) throw notFound('Quotation');
      if (!from.includes(q.status)) throw conflict(`A ${q.status} quotation cannot be marked ${to}`);
      await tx
        .update(quotation)
        .set({ status: to, ...(to === 'sent' ? { sentAt: new Date() } : { decidedAt: new Date() }), updatedAt: new Date() })
        .where(eq(quotation.id, id));
      await audit(tx, t, `quotation.${to}`, 'quotation', id, { status: q.status }, { status: to });
      return QuotationsController.load(tx, t.companyId, id);
    });
  }

  @Tenant('sales', 'quotation.create')
  @Post(':id/send')
  @HttpCode(200)
  send(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.transition(t, id, ['draft', 'sent'], 'sent');
  }

  @Tenant('sales', 'quotation.create')
  @Post(':id/accept')
  @HttpCode(200)
  accept(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.transition(t, id, ['draft', 'sent'], 'accepted');
  }

  @Tenant('sales', 'quotation.create')
  @Post(':id/decline')
  @HttpCode(200)
  decline(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.transition(t, id, ['draft', 'sent'], 'declined');
  }

  @Tenant('sales', 'quotation.create')
  @Get(':id/document')
  async document(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Query('format') format: string | undefined, @Res() res: Response) {
    const { q, brand } = await this.db.run(t, async (tx) => ({
      q: await QuotationsController.load(tx, t.companyId, id),
      brand: await this.documents.brand(tx, t.companyId),
    }));
    await this.documents.send(res, format, `${q.number}${q.version > 1 ? `-rev${q.version}` : ''}`, this.documents.quotation(brand, q), { pageNumbers: true });
  }
}
