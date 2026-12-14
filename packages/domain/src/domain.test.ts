import { describe, expect, it } from 'vitest';
import { computeValue, contractSummary, stageAmountsFromPercent } from './contract';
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


describe('phase 2 contract figures (requirements developer tests)', () => {
  it('2,000 sq. ft. labour contract at Rs. 600 plus Rs. 200,000 extras totals Rs. 1,400,000', () => {
    const v = computeValue({
      contractType: 'without_material',
      coveredArea: '2000',
      rate: '600',
      services: [
        { calcType: 'fixed', amount: '100000' },
        { calcType: 'fixed', amount: '100000' },
      ],
    });
    expect(v.base.toFixed(2)).toBe('1200000.00');
    expect(v.extras.toFixed(2)).toBe('200000.00');
    expect(v.total.toFixed(2)).toBe('1400000.00');
  });

  it('with-material example: 2,000 x 2,500 = 5,000,000; floor-wise area adds up the same', () => {
    expect(computeValue({ contractType: 'with_material', coveredArea: '2000', rate: '2500' }).total.toFixed(2)).toBe('5000000.00');
    const floors = computeValue({ contractType: 'with_material', rate: '2500', floors: [{ area: '1200' }, { area: '800' }] });
    expect(floors.coveredArea?.toString()).toBe('2000');
    expect(floors.total.toFixed(2)).toBe('5000000.00');
  });

  it('fixed price contracts take the entered price', () => {
    expect(computeValue({ contractType: 'fixed', baseValue: '750000', discount: '50000' }).total.toFixed(2)).toBe('700000.00');
    expect(() => computeValue({ contractType: 'fixed' })).toThrow(/price/);
  });

  it('receiving Rs. 1,250,000 against Rs. 5,000,000 leaves Rs. 3,750,000; due is only marked stages', () => {
    const pct = ['10', '15', '20', '20', '15', '15', '5'];
    const amounts = stageAmountsFromPercent('5000000', pct);
    expect(amounts.map((a) => a.toFixed(0))).toEqual(['500000', '750000', '1000000', '1000000', '750000', '750000', '250000']);
    const stages = amounts.map((a, i) => ({ id: `s${i}`, amount: a.toFixed(2), isDue: i <= 2 }));
    const s = contractSummary({
      originalValue: '5000000',
      variations: [],
      stages,
      receipts: [
        { amount: '500000', allocations: [{ paymentStageId: 's0', amount: '500000' }] },
        { amount: '400000', allocations: [{ paymentStageId: 's1', amount: '400000' }] },
        { amount: '350000', allocations: [{ paymentStageId: 's1', amount: '350000' }] },
      ],
    });
    expect(s.received.toFixed(2)).toBe('1250000.00');
    expect(s.remainingBalance.toFixed(2)).toBe('3750000.00');
    expect(s.unscheduled.toFixed(2)).toBe('0.00');
    // Stage 3 (ground-floor roof) was marked due and nothing is paid on it yet.
    expect(s.amountDue.toFixed(2)).toBe('1000000.00');
  });

  it('variations revise the value without hiding the original', () => {
    const s = contractSummary({
      originalValue: '1400000',
      variations: [
        { kind: 'addition', amount: '150000' },
        { kind: 'reduction', amount: '50000' },
      ],
      stages: [],
      receipts: [{ amount: '300000', allocations: [] }],
    });
    expect(s.originalValue.toFixed(2)).toBe('1400000.00');
    expect(s.revisedValue.toFixed(2)).toBe('1500000.00');
    expect(s.unallocated.toFixed(2)).toBe('300000.00');
    expect(s.remainingBalance.toFixed(2)).toBe('1200000.00');
  });
});

describe('custom work priced by item lines', () => {
  it('allows a custom quotation with no main price when it has item lines', () => {
    const v = computeValue({ contractType: 'custom', services: [{ calcType: 'qty_rate', qty: '1200', rate: '85' }, { calcType: 'fixed', amount: '150000' }] });
    expect(v.base.toFixed(2)).toBe('0.00');
    expect(v.total.toFixed(2)).toBe('252000.00');
  });
  it('still requires a price for a fixed contract', () => {
    expect(() => computeValue({ contractType: 'fixed', services: [{ calcType: 'fixed', amount: '1000' }] })).toThrow();
  });
});
