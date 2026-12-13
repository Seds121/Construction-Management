import { Decimal, money, sumMoney } from './money';

export interface PostingLine {
  ledgerAccountId: string;
  debit?: Decimal.Value;
  credit?: Decimal.Value;
}

export class UnbalancedEntryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnbalancedEntryError';
  }
}

/**
 * Validates a journal entry before it is sent to the database:
 * at least two lines, each line exactly one positive side, debits = credits.
 * The database enforces the same rules with check constraints and a deferred trigger.
 */
export function assertBalanced(lines: PostingLine[]): { total: Decimal } {
  if (lines.length < 2) throw new UnbalancedEntryError('A journal entry needs at least two lines');
  for (const line of lines) {
    const d = money(line.debit ?? 0);
    const c = money(line.credit ?? 0);
    if (d.isNegative() || c.isNegative()) throw new UnbalancedEntryError('Line amounts cannot be negative');
    if (d.isZero() === c.isZero()) throw new UnbalancedEntryError('Each line must have exactly one of debit or credit');
  }
  const debits = sumMoney(lines.map((l) => l.debit ?? 0));
  const credits = sumMoney(lines.map((l) => l.credit ?? 0));
  if (!debits.equals(credits)) {
    throw new UnbalancedEntryError(`Debits ${debits.toFixed(2)} do not equal credits ${credits.toFixed(2)}`);
  }
  return { total: debits };
}

/** The reversal of an entry: every line with debit and credit swapped. */
export function reverseLines<T extends PostingLine>(lines: T[]): T[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
}

/** Balance of an account from its lines, in the account's natural direction. */
export function accountBalance(
  lines: { debit: Decimal.Value; credit: Decimal.Value }[],
  normal: 'debit' | 'credit',
): Decimal {
  const net = sumMoney(lines.map((l) => new Decimal(l.debit).minus(new Decimal(l.credit))));
  return normal === 'debit' ? net : net.negated();
}
