import { Decimal, formatPKR, money } from './money';

/**
 * Quotation text helpers shared by the API (PDF), web and mobile.
 * Templates and clauses may contain placeholders that are filled from the
 * quotation's own figures, so the wording always matches the numbers.
 */

export const QUOTE_PLACEHOLDERS = ['rate', 'area', 'base_value', 'total', 'valid_until', 'company', 'customer', 'location'] as const;
export type QuotePlaceholder = (typeof QUOTE_PLACEHOLDERS)[number];

export interface PlaceholderValues {
  rate?: string | null;
  area?: string | null;
  baseValue?: string | null;
  total?: string | null;
  validUntil?: string | null;
  company?: string | null;
  customer?: string | null;
  location?: string | null;
}

/** Shown where a placeholder has no value yet, like a blank on a printed form. */
export const BLANK = '……';

function formatArea(v: string): string {
  const d = new Decimal(v);
  const s = d.isInteger() ? d.toFixed(0) : d.toFixed(2);
  const [w, f] = s.split('.');
  return `${(w ?? '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${f ? `.${f}` : ''} sq. ft.`;
}

function formatDate(v: string): string {
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Replaces {{rate}}, {{area}}, {{base_value}}, {{total}}, {{valid_until}}, {{company}}, {{customer}} and {{location}}; unknown names are left as written. */
export function fillPlaceholders(text: string, v: PlaceholderValues): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, name: string) => {
    switch (name) {
      case 'rate':
        return v.rate ? formatPKR(v.rate) : BLANK;
      case 'area':
        return v.area ? formatArea(v.area) : BLANK;
      case 'base_value':
        return v.baseValue ? formatPKR(v.baseValue) : BLANK;
      case 'total':
        return v.total ? formatPKR(v.total) : BLANK;
      case 'valid_until':
        return v.validUntil ? formatDate(v.validUntil) : BLANK;
      case 'company':
        return v.company || BLANK;
      case 'customer':
        return v.customer || BLANK;
      case 'location':
        return v.location || BLANK;
      default:
        return whole;
    }
  });
}

/**
 * Amount of each payment milestone as a share of the main work value.
 * The last milestone takes the rounding remainder so the amounts add up exactly.
 */
export function scheduleAmounts(base: Decimal.Value, percents: Decimal.Value[]): Decimal[] {
  const total = money(base);
  const out: Decimal[] = [];
  let used = new Decimal(0);
  percents.forEach((p, i) => {
    const amount = i === percents.length - 1 && new Decimal(sumPercent(percents)).eq(100) ? total.minus(used) : money(total.times(p).dividedBy(100));
    used = used.plus(amount);
    out.push(amount);
  });
  return out;
}

function sumPercent(percents: Decimal.Value[]): string {
  return percents.reduce<Decimal>((a, p) => a.plus(p), new Decimal(0)).toString();
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  if (n < 20) return ONES[n]!;
  const t = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t}-${ONES[n % 10]}` : t;
}

function below1000(n: number, joinAnd: boolean): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (r) parts.push(`${h || joinAnd ? 'and ' : ''}${below100(r)}`);
  return parts.join(' ');
}

/**
 * Rupee amount in words using the Pakistani numbering system (lakh, crore):
 * 3,046,280 -> "Rupees Thirty Lakh Forty-Six Thousand Two Hundred and Eighty only".
 */
export function rupeesInWords(value: Decimal.Value): string {
  const d = money(value);
  let rupees = d.trunc().toNumber();
  const paisa = d.minus(d.trunc()).times(100).toNumber();
  if (rupees === 0 && paisa === 0) return 'Rupees Zero only';
  const groups: [number, string][] = [];
  const crore = Math.floor(rupees / 10_000_000);
  rupees %= 10_000_000;
  const lakh = Math.floor(rupees / 100_000);
  rupees %= 100_000;
  const thousand = Math.floor(rupees / 1000);
  const rest = rupees % 1000;
  if (crore) groups.push([crore, 'Crore']);
  if (lakh) groups.push([lakh, 'Lakh']);
  if (thousand) groups.push([thousand, 'Thousand']);
  const words = groups.map(([n, unit]) => `${crore >= 1000 && unit === 'Crore' ? rupeesInWords(n).replace(/^Rupees | only$/g, '') : below1000(n, false)} ${unit}`);
  if (rest) words.push(below1000(rest, groups.length > 0));
  const p = paisa ? ` and ${below100(Math.round(paisa))} Paisa` : '';
  return `Rupees ${words.join(' ')}${p} only`;
}
