import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { IDEMPOTENCY_HEADER, ListQuery, ReverseEntryInput, type Transfer, TransferInput, type TransferSource } from '@seds/contracts';
import { alias } from 'drizzle-orm/pg-core';
import { appUser, material, materialTransfer, project, purchaseInvoice, purchaseLine, type Tx } from '@seds/db';
import { Decimal, money } from '@seds/domain';
import type { PermissionKey } from '@seds/permissions';
import { and, count, desc, eq, gte, ilike, inArray, lte, or, type SQL } from 'drizzle-orm';
import type { Response } from 'express';
import { z } from 'zod';
import { Tenant, TenantCtx, type TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, conflict, notFound, parse } from '../common/errors';
import { assertInScope, inScope, projectScope } from '../common/scope';
import { TenantDb } from '../db/db.module';
import { lockParty } from '../finance/party-balances';
import { nextDocumentNumber, PostingService } from '../finance/posting.service';
import { ON_REVERSE, requireKey } from '../finance/reverse-hooks';
import { reverseRecord } from '../finance/reverse-record';
import { ProjectsService } from '../sales/projects.service';
import { lineQuantities } from './invoices';

const NONE = '00000000-0000-0000-0000-000000000000';
const READ: PermissionKey[] = ['transfer.create', 'purchase.create', 'party.read_balance', 'ledger.read', 'dashboard.project'];
const fromP = alias(project, 'from_project');
const toP = alias(project, 'to_project');
const TransferListQuery = ListQuery.extend({ projectId: z.uuid().optional(), materialId: z.uuid().optional(), from: z.iso.date().optional(), to: z.iso.date().optional() });
const fmt = (d: Decimal) => d.toFixed(3).replace(/\.?0+$/, '');

ON_REVERSE.material_transfer = async (tx, entryId, reversalId) => {
  const [m] = await tx
    .update(materialTransfer)
    .set({ status: 'reversed', reversalEntryId: reversalId })
    .where(eq(materialTransfer.journalEntryId, entryId))
    .returning();
  if (!m) return;
  // The receiving project may already have sent some of it on; it cannot go below zero.
  const q = (await lineQuantities(tx, m.purchaseLineId))!;
  if (q.available(m.toProjectId).lt(0)) throw conflict('The receiving project has already transferred or returned this material. Reverse that first.');
  await tx.update(project).set({ lastActivityAt: new Date() }).where(inArray(project.id, [m.fromProjectId, m.toProjectId]));
};

/**
 * Leftover material moved between sites. One linked entry moves the original
 * recorded cost from the sending project to the receiving one; no purchase,
 * payment or company expense is created. Quantities are recorded quantities,
 * never physical stock: the employee confirms the material exists.
 */
@Controller()
export class TransfersController {
  constructor(
    private readonly db: TenantDb,
    private readonly posting: PostingService,
    private readonly projects: ProjectsService,
  ) {}

  private async transfers(tx: Tx, t: TenantContext, where: (SQL | undefined)[], page?: { limit: number; offset: number }): Promise<Transfer[]> {
    const scope = projectScope(t, READ);
    if (scope !== null) {
      const ids = scope.length ? scope : [NONE];
      where.push(or(inArray(materialTransfer.fromProjectId, ids), inArray(materialTransfer.toProjectId, ids)));
    }
    const q = tx
      .select({
        m: materialTransfer,
        from: { id: fromP.id, code: fromP.code, name: fromP.name },
        to: { id: toP.id, code: toP.code, name: toP.name },
        material: { id: material.id, name: material.name },
        purchase: { id: purchaseInvoice.id, number: purchaseInvoice.number, invoiceRef: purchaseInvoice.invoiceRef },
        user: { id: appUser.id, name: appUser.name },
      })
      .from(materialTransfer)
      .innerJoin(fromP, eq(fromP.id, materialTransfer.fromProjectId))
      .innerJoin(toP, eq(toP.id, materialTransfer.toProjectId))
      .innerJoin(material, eq(material.id, materialTransfer.materialId))
      .innerJoin(purchaseLine, eq(purchaseLine.id, materialTransfer.purchaseLineId))
      .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseLine.invoiceId))
      .leftJoin(appUser, eq(appUser.id, materialTransfer.enteredBy))
      .where(and(eq(materialTransfer.companyId, t.companyId), ...where))
      .orderBy(desc(materialTransfer.date), desc(materialTransfer.createdAt));
    const rows = page ? await q.limit(page.limit).offset(page.offset) : await q;
    return rows.map((r) => ({
      id: r.m.id,
      number: r.m.number,
      fromProject: r.from,
      toProject: r.to,
      material: r.material,
      purchase: { ...r.purchase, lineId: r.m.purchaseLineId },
      qty: r.m.qty,
      unit: r.m.unit,
      unitCost: r.m.unitCost,
      value: r.m.value,
      date: r.m.date,
      remarks: r.m.remarks,
      status: r.m.status,
      journalEntryId: r.m.journalEntryId,
      reversalEntryId: r.m.reversalEntryId,
      enteredBy: r.user?.id ? r.user : { id: r.m.enteredBy, name: 'Former user' },
      createdAt: r.m.createdAt.toISOString(),
    }));
  }

  /**
   * Purchase lines a project could send: recorded quantity (purchased, less
   * returns, plus transfers in, less transfers out). Not physical stock.
   */
  @Tenant('transfers', 'transfer.create')
  @Get('projects/:id/transfer-sources')
  sources(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string): Promise<TransferSource[]> {
    return this.db.run(t, async (tx) => {
      assertInScope(t, 'transfer.create', id);
      const lines = await tx
        .selectDistinct({
          lineId: purchaseLine.id,
          number: purchaseInvoice.number,
          invoiceRef: purchaseInvoice.invoiceRef,
          date: purchaseInvoice.date,
          material: { id: material.id, name: material.name },
          unit: purchaseLine.unit,
          unitRate: purchaseLine.unitRate,
        })
        .from(purchaseLine)
        .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseLine.invoiceId))
        .innerJoin(material, eq(material.id, purchaseLine.materialId))
        .leftJoin(materialTransfer, and(eq(materialTransfer.purchaseLineId, purchaseLine.id), eq(materialTransfer.toProjectId, id)))
        .where(and(eq(purchaseLine.companyId, t.companyId), eq(purchaseInvoice.status, 'posted'), or(eq(purchaseInvoice.projectId, id), eq(materialTransfer.toProjectId, id))));
      const out: TransferSource[] = [];
      for (const l of lines) {
        const avail = (await lineQuantities(tx, l.lineId))!.available(id);
        if (avail.gt(0)) {
          out.push({ purchaseLineId: l.lineId, purchaseNumber: l.number, invoiceRef: l.invoiceRef, date: l.date, material: l.material, unit: l.unit, unitRate: l.unitRate, recordedAvailable: avail.toFixed(3) });
        }
      }
      return out.sort((a, b) => b.date.localeCompare(a.date));
    });
  }

  @Tenant('transfers', READ)
  @Get('transfers')
  list(@TenantCtx() t: TenantContext, @Query() query: unknown) {
    const q = parse(TransferListQuery, query);
    return this.db.run(t, async (tx) => {
      const where: (SQL | undefined)[] = [];
      if (q.projectId) where.push(or(eq(materialTransfer.fromProjectId, q.projectId), eq(materialTransfer.toProjectId, q.projectId)));
      if (q.materialId) where.push(eq(materialTransfer.materialId, q.materialId));
      if (q.from) where.push(gte(materialTransfer.date, q.from));
      if (q.to) where.push(lte(materialTransfer.date, q.to));
      if (q.q) where.push(or(ilike(materialTransfer.number, `%${q.q}%`), ilike(material.name, `%${q.q}%`), ilike(fromP.name, `%${q.q}%`), ilike(toP.name, `%${q.q}%`)));
      const items = await this.transfers(tx, t, [...where], { limit: q.limit, offset: (q.page - 1) * q.limit });
      const scope = projectScope(t, READ);
      if (scope !== null) {
        const ids = scope.length ? scope : [NONE];
        where.push(or(inArray(materialTransfer.fromProjectId, ids), inArray(materialTransfer.toProjectId, ids)));
      }
      const [total] = await tx
        .select({ n: count() })
        .from(materialTransfer)
        .innerJoin(fromP, eq(fromP.id, materialTransfer.fromProjectId))
        .innerJoin(toP, eq(toP.id, materialTransfer.toProjectId))
        .innerJoin(material, eq(material.id, materialTransfer.materialId))
        .where(and(eq(materialTransfer.companyId, t.companyId), ...where));
      return { items, total: total?.n ?? 0, page: q.page, limit: q.limit };
    });
  }

  @Tenant('transfers', READ)
  @Get('transfers/:id')
  get(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.run(t, async (tx) => {
      const [m] = await this.transfers(tx, t, [eq(materialTransfer.id, id)]);
      if (!m) throw notFound('Transfer');
      return m;
    });
  }

  /** Dr project material cost (receiving) / Cr project material cost (sending), at the original unit rate. */
  @Tenant('transfers', 'transfer.create')
  @Post('transfers')
  async create(@TenantCtx() t: TenantContext, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const input = parse(TransferInput, body);
    const idem = requireKey(key);
    const { entryId, replay } = await this.posting.once(t, idem, async (tx) => {
      const ps = await tx.select({ id: project.id, code: project.code }).from(project).where(and(inArray(project.id, [input.fromProjectId, input.toProjectId]), eq(project.companyId, t.companyId)));
      const from = ps.find((p) => p.id === input.fromProjectId);
      const to = ps.find((p) => p.id === input.toProjectId);
      if (!from || !inScope(t, 'transfer.create', from.id)) throw new AppError(400, 'validation_failed', 'Choose the sending project', { fromProjectId: ['Unknown project'] });
      if (!to || !inScope(t, 'transfer.create', to.id)) throw new AppError(400, 'validation_failed', 'Choose the receiving project', { toProjectId: ['Unknown project'] });
      const [l] = await tx
        .select({ line: purchaseLine, status: purchaseInvoice.status, materialName: material.name })
        .from(purchaseLine)
        .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseLine.invoiceId))
        .innerJoin(material, eq(material.id, purchaseLine.materialId))
        .where(and(eq(purchaseLine.id, input.purchaseLineId), eq(purchaseLine.companyId, t.companyId)));
      if (!l || l.status !== 'posted') throw new AppError(400, 'validation_failed', 'Choose the original purchase', { purchaseLineId: ['Unknown purchase'] });
      // Serialise transfers and returns of one purchase line so two cannot both use the same quantity.
      await lockParty(tx, 'purchase_line', l.line.id);
      const avail = (await lineQuantities(tx, l.line.id))!.available(from.id);
      if (new Decimal(input.qty).gt(avail)) {
        throw new AppError(400, 'validation_failed', `Only ${fmt(avail)} ${l.line.unit} of this purchase is recorded on ${from.code}`, { qty: ['More than recorded'] });
      }
      const value = money(new Decimal(input.qty).times(l.line.unitRate));
      const number = await nextDocumentNumber(tx, t.companyId, 'transfer');
      const entryId = await this.posting.post(tx, t, {
        sourceType: 'material_transfer',
        date: input.date,
        memo: `Transfer ${number} · ${input.qty} ${l.line.unit} ${l.materialName} · ${from.code} → ${to.code}`,
        idempotencyKey: idem,
        lines: [
          { account: 'project_material_cost', debit: value.toFixed(2), projectId: to.id },
          { account: 'project_material_cost', credit: value.toFixed(2), projectId: from.id },
        ],
      });
      const [m] = await tx
        .insert(materialTransfer)
        .values({
          companyId: t.companyId,
          number,
          fromProjectId: from.id,
          toProjectId: to.id,
          purchaseLineId: l.line.id,
          materialId: l.line.materialId,
          qty: input.qty,
          unit: l.line.unit,
          unitCost: l.line.unitRate,
          value: value.toFixed(2),
          date: input.date,
          remarks: input.remarks ?? null,
          journalEntryId: entryId,
          idempotencyKey: idem,
          enteredBy: t.userId,
        })
        .returning({ id: materialTransfer.id });
      await this.projects.touch(tx, from.id);
      await this.projects.touch(tx, to.id);
      await audit(tx, t, 'transfer.create', 'material_transfer', m!.id, null, { number, qty: input.qty, value: value.toFixed(2) });
      return entryId;
    });
    res.status(replay ? 200 : 201);
    return this.db.run(t, async (tx) => {
      const [m] = await this.transfers(tx, t, [eq(materialTransfer.journalEntryId, entryId)]);
      if (!m) throw notFound('Transfer');
      return m;
    });
  }

  /** Reverses both sides as one linked correction. */
  @Tenant('transfers', 'entry.reverse')
  @Post('transfers/:id/reverse')
  async reverse(@TenantCtx() t: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @Headers(IDEMPOTENCY_HEADER) key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const { reason } = parse(ReverseEntryInput, body);
    const { replay } = await reverseRecord(this.posting, t, requireKey(key), reason, 'material_transfer', async (tx) => {
      const [m] = await this.transfers(tx, t, [eq(materialTransfer.id, id)]);
      if (!m) throw notFound('Transfer');
      return m;
    });
    res.status(replay ? 200 : 201);
    return this.get(t, id);
  }
}
