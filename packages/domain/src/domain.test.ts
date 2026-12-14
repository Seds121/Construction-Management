import { describe, expect, it } from 'vitest';
import { accountBalance, assertBalanced, formatPKR, reverseLines, sumMoney, toMoneyString, UnbalancedEntryError } from './index';

describe('money', () => {
  it('adds without floating point error', () => {
    expect(sumMoney(['0.10', '0.20']).toFixed(2)).toBe('0.30');
    expect(toMoneyString('1200000')).toBe('1200000.00');
  });
  it('formats PKR', () => {
    expect(formatPKR('1400000')).toBe('Rs. 1,400,000');
    expect(formatPKR('5000.5')).toBe('Rs. 5,000.50');
    expect(formatPKR('-750000')).toBe('-Rs. 750,000');
  });
});

describe('ledger', () => {
  it('accepts a balanced entry', () => {
    const { total } = assertBalanced([
      { ledgerAccountId: 'cash', debit: '1000000' },
      { ledgerAccountId: 'equity', credit: '1000000' },
    ]);
    expect(total.toFixed(2)).toBe('1000000.00');
  });
  it('rejects unbalanced, one-sided and single-line entries', () => {
    expect(() => assertBalanced([{ ledgerAccountId: 'a', debit: '10' }, { ledgerAccountId: 'b', credit: '9' }])).toThrow(UnbalancedEntryError);
    expect(() => assertBalanced([{ ledgerAccountId: 'a', debit: '10', credit: '10' }, { ledgerAccountId: 'b', credit: '0' }])).toThrow(UnbalancedEntryError);
    expect(() => assertBalanced([{ ledgerAccountId: 'a', debit: '10' }])).toThrow(UnbalancedEntryError);
  });
  it('reverses by swapping sides and nets to zero', () => {
    const lines = [
      { ledgerAccountId: 'cash', debit: '500', credit: '0' },
      { ledgerAccountId: 'deposits', debit: '0', credit: '500' },
    ];
    const all = [...lines, ...reverseLines(lines)];
    expect(accountBalance(all.filter((l) => l.ledgerAccountId === 'cash'), 'debit').toFixed(2)).toBe('0.00');
  });
  it('reads the company account example from section 11A', () => {
    const cash = [
      { debit: '1000000', credit: '0' },
      { debit: '1250000', credit: '0' },
      { debit: '0', credit: '550000' },
      { debit: '0', credit: '300000' },
      { debit: '0', credit: '100000' },
    ];
    expect(accountBalance(cash, 'debit').toFixed(2)).toBe('1300000.00');
  });
});
