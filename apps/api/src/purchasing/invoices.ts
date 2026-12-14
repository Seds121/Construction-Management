import { journalEntry, materialTransfer, purchaseInvoice, purchaseLine, purchaseReturn, supplierPayment, supplierPaymentAllocation, type Tx } from '@seds/db';
import { Decimal } from '@seds/domain';
import { and, eq, inArray, isNull, notExists, or, sql } from 'drizzle-orm';

const NONE = '00000000-0000-0000-0000-000000000000';

/**
 * An allocation counts while its payment is posted and, if it was applied
 * later from an advance, its own entry has not been reversed.
 */
export function activeAllocation(tx: Tx) {
  return and(
    eq(supplierPayment.status, 'posted'),
    or(
      isNull(supplierPaymentAllocation.journalEntryId),
      notExists(tx.select({ id: journalEntry.id }).from(journalEntry).where(eq(journalEntry.reversesId, supplierPaymentAllocation.journalEntryId))),
    ),
  );
}

export interface InvoiceBalance {
  total: Decimal;
  paidNow: Decimal;
  allocated: Decimal;
  returned: Decimal;
  outstanding: Decimal;
}

/** What is still owed on each invoice: total less paid at purchase, payments applied and posted returns. */
export async function invoiceBalances(tx: Tx, ids: string[]): Promise<Map<string, InvoiceBalance>> {
  const list = ids.length ? ids : [NONE];
  const inv = await tx.select({ id: purchaseInvoice.id, total: purchaseInvoice.total, paidNow: purchaseInvoice.paidNow }).from(purchaseInvoice).where(inArray(purchaseInvoice.id, list));
  const alloc = await tx
    .select({ id: supplierPaymentAllocation.invoiceId, v: sql<string>`sum(${supplierPaymentAllocation.amount})::text` })
    .from(supplierPaymentAllocation)
    .innerJoin(supplierPayment, eq(supplierPayment.id, supplierPaymentAllocation.paymentId))
    .where(and(inArray(supplierPaymentAllocation.invoiceId, list), activeAllocation(tx)))
    .groupBy(supplierPaymentAllocation.invoiceId);
  const ret = await tx
    .select({ id: purchaseReturn.invoiceId, v: sql<string>`sum(${purchaseReturn.amount})::text` })
    .from(purchaseReturn)
    .where(and(inArray(purchaseReturn.invoiceId, list), eq(purchaseReturn.status, 'posted')))
    .groupBy(purchaseReturn.invoiceId);
  return new Map(
    inv.map((i) => {
      const allocated = new Decimal(alloc.find((a) => a.id === i.id)?.v ?? 0);
      const returned = new Decimal(ret.find((a) => a.id === i.id)?.v ?? 0);
      const total = new Decimal(i.total);
      const paidNow = new Decimal(i.paidNow);
      return [i.id, { total, paidNow, allocated, returned, outstanding: Decimal.max(0, total.minus(paidNow).minus(allocated).minus(returned)) }];
    }),
  );
}

export interface LineQuantities {
  invoiceProjectId: string;
  qty: Decimal;
  returned: Decimal;
  /** Recorded quantity per project: purchased (less returns) plus transfers in, less transfers out. Not physical stock. */
  available: (projectId: string) => Decimal;
  transferredOut: Decimal;
}

/** Recorded quantities of one purchase line, from posted returns and transfers. */
export async function lineQuantities(tx: Tx, lineId: string): Promise<LineQuantities | null> {
  const [l] = await tx
    .select({ qty: purchaseLine.qty, projectId: purchaseInvoice.projectId })
    .from(purchaseLine)
    .innerJoin(purchaseInvoice, eq(purchaseInvoice.id, purchaseLine.invoiceId))
    .where(eq(purchaseLine.id, lineId));
  if (!l) return null;
  const [r] = await tx
    .select({ v: sql<string>`coalesce(sum(${purchaseReturn.qty}), 0)::text` })
    .from(purchaseReturn)
    .where(and(eq(purchaseReturn.purchaseLineId, lineId), eq(purchaseReturn.status, 'posted')));
  const transfers = await tx
    .select({ from: materialTransfer.fromProjectId, to: materialTransfer.toProjectId, qty: materialTransfer.qty })
    .from(materialTransfer)
    .where(and(eq(materialTransfer.purchaseLineId, lineId), eq(materialTransfer.status, 'posted')));
  const qty = new Decimal(l.qty);
  const returned = new Decimal(r?.v ?? 0);
  return {
    invoiceProjectId: l.projectId,
    qty,
    returned,
    transferredOut: transfers.filter((x) => x.from === l.projectId).reduce((s, x) => s.plus(x.qty), new Decimal(0)),
    available: (projectId) => {
      let v = projectId === l.projectId ? qty.minus(returned) : new Decimal(0);
      for (const x of transfers) {
        if (x.to === projectId) v = v.plus(x.qty);
        if (x.from === projectId) v = v.minus(x.qty);
      }
      return v;
    },
  };
}
