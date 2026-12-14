import type { SupplierBalance, TeamBalance } from '@seds/contracts';
import { journalEntry, journalLine, ledgerAccount, type Tx } from '@seds/db';
import { Decimal, sumMoney } from '@seds/domain';
import { and, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';
import type { ReverseContext } from './reverse-hooks';

const NONE = '00000000-0000-0000-0000-000000000000';

export interface DimRow {
  partyId: string;
  projectId: string | null;
  systemKey: string | null;
  isMoney: boolean;
  sourceType: string;
  debit: string;
  credit: string;
}

/**
 * Ledger totals for teams or suppliers, by party, project, account and source.
 * Balances are always read from the ledger, never from a stored total.
 * projectIds narrows to those projects (a project-scoped user); null = all.
 */
export async function dimensionTotals(
  tx: Tx,
  companyId: string,
  dim: 'team' | 'supplier',
  filter: { partyId?: string; projectIds?: string[] | null; projectId?: string } = {},
): Promise<DimRow[]> {
  const col = dim === 'team' ? journalLine.teamId : journalLine.supplierId;
  const where: (SQL | undefined)[] = [eq(journalLine.companyId, companyId), isNotNull(col)];
  if (filter.partyId) where.push(eq(col, filter.partyId));
  if (filter.projectId) where.push(eq(journalLine.projectId, filter.projectId));
  if (filter.projectIds) where.push(inArray(journalLine.projectId, filter.projectIds.length ? filter.projectIds : [NONE]));
  return tx
    .select({
      partyId: sql<string>`${col}`,
      projectId: journalLine.projectId,
      systemKey: ledgerAccount.systemKey,
      isMoney: sql<boolean>`${ledgerAccount.id} in (select ma.ledger_account_id from money_account ma where ma.company_id = ${companyId})`,
      sourceType: journalEntry.sourceType,
      debit: sql<string>`coalesce(sum(${journalLine.debit}), 0)::text`,
      credit: sql<string>`coalesce(sum(${journalLine.credit}), 0)::text`,
    })
    .from(journalLine)
    .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
    .innerJoin(journalEntry, eq(journalEntry.id, journalLine.entryId))
    .where(and(...where))
    .groupBy(col, journalLine.projectId, ledgerAccount.id, ledgerAccount.systemKey, journalEntry.sourceType);
}

const dr = (rows: DimRow[], pick: (r: DimRow) => boolean) => sumMoney(rows.filter(pick).map((r) => new Decimal(r.debit).minus(r.credit)));
const cr = (rows: DimRow[], pick: (r: DimRow) => boolean) => sumMoney(rows.filter(pick).map((r) => new Decimal(r.credit).minus(r.debit)));

export function teamBalance(rows: DimRow[]): TeamBalance {
  const payable = cr(rows, (r) => r.systemKey === 'team_payable');
  const advance = dr(rows, (r) => r.systemKey === 'team_advances');
  return {
    workValue: dr(rows, (r) => r.systemKey === 'project_team_cost').toFixed(2),
    paid: cr(rows, (r) => r.isMoney).toFixed(2),
    payable: payable.toFixed(2),
    advance: advance.toFixed(2),
    balance: payable.minus(advance).toFixed(2),
  };
}

export function supplierBalance(rows: DimRow[]): SupplierBalance {
  const outstanding = cr(rows, (r) => r.systemKey === 'supplier_payable');
  const advance = dr(rows, (r) => r.systemKey === 'supplier_advances');
  return {
    purchases: dr(rows, (r) => r.systemKey === 'project_material_cost' && r.sourceType === 'purchase').toFixed(2),
    returns: cr(rows, (r) => r.systemKey === 'project_material_cost' && r.sourceType === 'purchase_return').toFixed(2),
    paid: cr(rows, (r) => r.isMoney).toFixed(2),
    outstanding: outstanding.toFixed(2),
    advance: advance.toFixed(2),
    balance: outstanding.minus(advance).toFixed(2),
  };
}

/** Groups rows by a key and applies a balance function to each group. */
export function groupBalances<T>(rows: DimRow[], key: (r: DimRow) => string, fn: (rows: DimRow[]) => T): Map<string, T> {
  const groups = new Map<string, DimRow[]>();
  for (const r of rows) {
    const k = key(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return new Map([...groups].map(([k, v]) => [k, fn(v)]));
}

/** Serialises postings for one team or supplier, so two payments cannot both use the same advance. */
export async function lockParty(tx: Tx, kind: 'team' | 'supplier' | 'purchase_line' | 'salary_obligation' | 'salary_month', id: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${kind}:${id}`}))`);
}

/**
 * After a reversal, keeps payables and advances on their own sides: an unpaid
 * balance is never shown as a negative advance, nor an overpayment as a
 * negative liability. Posts one reclassification entry when needed.
 */
export async function normalizeParty(tx: Tx, ctx: ReverseContext, kind: 'team' | 'supplier', partyId: string, projectId: string | null) {
  const rows = (await dimensionTotals(tx, ctx.t.companyId, kind, { partyId })).filter((r) => (kind === 'team' ? r.projectId === projectId : true));
  const payableKey = kind === 'team' ? 'team_payable' : 'supplier_payable';
  const advanceKey = kind === 'team' ? 'team_advances' : 'supplier_advances';
  const payable = cr(rows, (r) => r.systemKey === payableKey);
  const advance = dr(rows, (r) => r.systemKey === advanceKey);
  const dims = kind === 'team' ? { teamId: partyId, projectId } : { supplierId: partyId, projectId: null };
  let lines: { account: typeof payableKey | typeof advanceKey; debit?: string; credit?: string }[] = [];
  if (payable.lt(0)) {
    const x = payable.neg().toFixed(2);
    lines = [
      { account: advanceKey, debit: x },
      { account: payableKey, credit: x },
    ];
  } else if (advance.lt(0)) {
    const x = advance.neg().toFixed(2);
    lines = [
      { account: advanceKey, debit: x },
      { account: payableKey, credit: x },
    ];
  }
  if (!lines.length) return;
  await ctx.posting.post(tx, ctx.t, {
    sourceType: 'balance_reclass',
    sourceId: partyId,
    date: new Date().toISOString().slice(0, 10),
    memo: payable.lt(0) ? 'Overpayment held as advance after a correction' : 'Applied advance restored to unpaid balance after a correction',
    idempotencyKey: `${ctx.key}:reclass`,
    lines: lines.map((l) => ({ ...l, ...dims })),
  });
}
