import Decimal from 'decimal.js';

/**
 * Money is PKR with two decimal places. Amounts travel as strings ("1400000.00")
 * so no JavaScript float ever touches them; arithmetic uses decimal.js.
 */
export type MoneyString = string;

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

const MONEY_RE = /^-?\d{1,12}(\.\d{1,2})?$/;

export function isMoney(value: string): boolean {
  return MONEY_RE.test(value);
}

export function money(value: Decimal.Value): Decimal {
  return new Decimal(value).toDecimalPlaces(2);
}

export function toMoneyString(value: Decimal.Value): MoneyString {
  return money(value).toFixed(2);
}

export function sumMoney(values: Decimal.Value[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(new Decimal(v)), new Decimal(0)).toDecimalPlaces(2);
}

/** "Rs. 1,400,000" — whole rupees when there are no paisa, otherwise two places. */
export function formatPKR(value: Decimal.Value): string {
  const d = money(value);
  const negative = d.isNegative();
  const abs = d.abs();
  const fixed = abs.isInteger() ? abs.toFixed(0) : abs.toFixed(2);
  const [whole, frac] = fixed.split('.');
  const grouped = (whole ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}Rs. ${grouped}${frac ? `.${frac}` : ''}`;
}
