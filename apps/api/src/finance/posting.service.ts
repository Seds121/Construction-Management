import { Injectable } from '@nestjs/common';
import type { JournalEntry } from '@seds/contracts';
import { documentSequence, type DocType, journalEntry, journalLine, ledgerAccount, type LedgerSystemKey, type Tx } from '@seds/db';
import { assertBalanced, toMoneyString, UnbalancedEntryError } from '@seds/domain';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { TenantContext } from '../common/access';
import { audit } from '../common/audit';
import { AppError, notFound, pgCode } from '../common/errors';
import { TenantDb } from '../db/db.module';

export interface PostingLineInput {
  account: LedgerSystemKey | { id: string };
  debit?: string;
  credit?: string;
  projectId?: string | null;
  customerId?: string | null;
  supplierId?: string | null;
  teamId?: string | null;
  employeeId?: string | null;
}

export interface PostingInput {
  sourceType: string;
  sourceId?: string | null;
  date: string;
  memo?: string | null;
  idempotencyKey: string;
  reversesId?: string | null;
  lines: PostingLineInput[];
}

/** Allocates the next human document number (RCP-0001, JE-00001 …) inside the caller's transaction. */
export async function nextDocumentNumber(tx: Tx, companyId: string, docType: DocType): Promise<string> {
  const [row] = await tx
    .update(documentSequence)
    .set({ nextValue: sql`${documentSequence.nextValue} + 1` })
    .where(and(eq(documentSequence.companyId, companyId), eq(documentSequence.docType, docType)))
    .returning({ prefix: documentSequence.prefix, padding: documentSequence.padding, n: sql<number>`${documentSequence.nextValue} - 1` });
  if (!row) throw new Error(`No document sequence ${docType}`);
  return `${row.prefix}-${String(row.n).padStart(row.padding, '0')}`;
}

/**
 * Writes balanced journal entries. Every business form calls this inside the
 * same transaction as its own record, so the record and its ledger lines
 * commit together or not at all. The database re-checks balance at commit.
 */
@Injectable()
export class PostingService {
  constructor(private readonly db: TenantDb) {}

  /** Inserts one entry and its lines. Call inside a tenant transaction. */
  async post(tx: Tx, t: TenantContext, input: PostingInput): Promise<string> {
    try {
      assertBalanced(
        input.lines.map((l) => ({ ledgerAccountId: 'x', debit: l.debit ?? 0, credit: l.credit ?? 0 })),
      );
    } catch (e) {
      if (e instanceof UnbalancedEntryError) throw new AppError(400, 'validation_failed', e.message);
      throw e;
    }
    const keys = input.lines.flatMap((l) => (typeof l.account === 'string' ? [l.account] : []));
    const ids = input.lines.flatMap((l) => (typeof l.account === 'string' ? [] : [l.account.id]));
    const accounts = await tx
      .select({ id: ledgerAccount.id, systemKey: ledgerAccount.systemKey })
      .from(ledgerAccount)
      .where(
        and(
          eq(ledgerAccount.companyId, t.companyId),
          sql`(${keys.length ? inArray(ledgerAccount.systemKey, keys) : sql`false`} or ${ids.length ? inArray(ledgerAccount.id, ids) : sql`false`})`,
        ),
      );
    const resolve = (a: PostingLineInput['account']) => {
      const found = typeof a === 'string' ? accounts.find((x) => x.systemKey === a) : accounts.find((x) => x.id === a.id);
      if (!found) throw new Error(`Ledger account ${typeof a === 'string' ? a : a.id} not found`);
      return found.id;
    };

    const number = await nextDocumentNumber(tx, t.companyId, 'journal');
    const [entry] = await tx
      .insert(journalEntry)
      .values({
        companyId: t.companyId,
        number,
        date: input.date,
        sourceType: input.sourceType,
        sourceId: input.sourceId ?? null,
        memo: input.memo ?? null,
        reversesId: input.reversesId ?? null,
        idempotencyKey: input.idempotencyKey,
        postedBy: t.userId,
      })
      .returning({ id: journalEntry.id });
    await tx.insert(journalLine).values(
      input.lines.map((l) => ({
        entryId: entry!.id,
        companyId: t.companyId,
        ledgerAccountId: resolve(l.account),
        debit: toMoneyString(l.debit ?? 0),
        credit: toMoneyString(l.credit ?? 0),
        projectId: l.projectId ?? null,
        customerId: l.customerId ?? null,
        supplierId: l.supplierId ?? null,
        teamId: l.teamId ?? null,
        employeeId: l.employeeId ?? null,
      })),
    );
    await audit(tx, t, input.reversesId ? 'entry.reverse' : 'entry.post', 'journal_entry', entry!.id, null, {
      number,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
    });
    return entry!.id;
  }

  /**
   * Runs a posting exactly once per idempotency key. A repeat (double click,
   * mobile retry, or two concurrent requests) returns the first entry.
   */
  async once(t: TenantContext, idempotencyKey: string, work: (tx: Tx) => Promise<string>): Promise<{ entryId: string; replay: boolean }> {
    const existing = await this.findByKey(t, idempotencyKey);
    if (existing) return { entryId: existing, replay: true };
    try {
      return { entryId: await this.db.run(t, work), replay: false };
    } catch (err) {
      // A concurrent request with the same key may have committed first. Its effect can surface here as
      // any error (a unique violation, or a business check such as "already reversed"), so whenever the
      // key now exists, answer with the winner's result.
      const winner = await this.findByKey(t, idempotencyKey);
      if (winner) return { entryId: winner, replay: true };
      const pg = pgCode(err);
      if (pg.code === '23505' && pg.constraint === 'journal_entry_reverses_uq') {
        throw new AppError(409, 'already_reversed', 'This entry has already been reversed');
      }
      throw err;
    }
  }

  private findByKey(t: TenantContext, key: string) {
    return this.db.run(t, async (tx) => {
      const [e] = await tx
        .select({ id: journalEntry.id })
        .from(journalEntry)
        .where(and(eq(journalEntry.companyId, t.companyId), eq(journalEntry.idempotencyKey, key)));
      return e?.id ?? null;
    });
  }

  /** Posts the mirror image of an entry. An entry can be reversed once; a reversal cannot be reversed. */
  async reverse(tx: Tx, t: TenantContext, entryId: string, reason: string, idempotencyKey: string): Promise<string> {
    const original = await this.load(tx, entryId);
    if (original.reversesId) throw new AppError(409, 'already_reversed', 'A reversal cannot be reversed; post a new entry instead');
    if (original.reversedById) throw new AppError(409, 'already_reversed', 'This entry has already been reversed');
    const lines = await tx.select().from(journalLine).where(eq(journalLine.entryId, entryId));
    const today = new Date().toISOString().slice(0, 10);
    return this.post(tx, t, {
      sourceType: original.sourceType,
      sourceId: original.sourceId,
      date: today,
      memo: `Reversal of ${original.number}: ${reason}`,
      idempotencyKey,
      reversesId: entryId,
      lines: lines.map((l) => ({
        account: { id: l.ledgerAccountId },
        debit: l.credit,
        credit: l.debit,
        projectId: l.projectId,
        customerId: l.customerId,
        supplierId: l.supplierId,
        teamId: l.teamId,
        employeeId: l.employeeId,
      })),
    });
  }

  async load(tx: Tx, entryId: string): Promise<JournalEntry> {
    const [e] = await tx.select().from(journalEntry).where(eq(journalEntry.id, entryId));
    if (!e) throw notFound('Entry');
    const [rev] = await tx.select({ id: journalEntry.id }).from(journalEntry).where(eq(journalEntry.reversesId, entryId));
    const lines = await tx
      .select({
        id: journalLine.id,
        ledgerAccountId: journalLine.ledgerAccountId,
        ledgerAccountName: ledgerAccount.name,
        debit: journalLine.debit,
        credit: journalLine.credit,
      })
      .from(journalLine)
      .innerJoin(ledgerAccount, eq(ledgerAccount.id, journalLine.ledgerAccountId))
      .where(eq(journalLine.entryId, entryId))
      .orderBy(asc(journalLine.id));
    return {
      id: e.id,
      number: e.number,
      date: e.date,
      sourceType: e.sourceType,
      sourceId: e.sourceId,
      memo: e.memo,
      reversesId: e.reversesId,
      reversedById: rev?.id ?? null,
      postedBy: e.postedBy,
      postedAt: e.postedAt.toISOString(),
      lines,
    };
  }
}
