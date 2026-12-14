import { type Expense, type Report, type SalaryPayment } from '@seds/contracts';
import { formatPKR } from '@seds/domain';
import { type Brand, date, esc, layout, pkr } from './layout';

const METHOD: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', cheque: 'Cheque' };
const cancelled = (s: string) => (s === 'reversed' ? ' <span class="stamp">Cancelled</span>' : '');
const signatures = `<table style="margin-top:46px"><tr><td style="border:0;border-top:1px solid #9aa5b1;width:40%">Paid by</td><td style="border:0"></td><td style="border:0;border-top:1px solid #9aa5b1;width:40%">Received / approved by</td></tr></table>`;
const month = (iso: string) => esc(new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));

/** Expense voucher (10A, internal). */
export function expenseHtml(brand: Brand, e: Expense): string {
  const body = `
<div class="meta">Voucher No. ${esc(e.number)} · Date ${date(e.date)}${cancelled(e.status)}</div>
<table class="kv">
<tr><td>Category</td><td>${esc(e.category.name)}</td></tr>
<tr><td>Description</td><td>${esc(e.description)}</td></tr>
<tr><td>Allocation</td><td>${e.project ? `Project: ${esc(e.project.name)} (${esc(e.project.code)})` : 'Company overhead'}</td></tr>
<tr><td>Amount</td><td><strong>${pkr(e.amount)}</strong></td></tr>
<tr><td>Payment method</td><td>${esc(METHOD[e.method] ?? e.method)}${e.reference ? ` · Ref. ${esc(e.reference)}` : ''}</td></tr>
<tr><td>Paid from</td><td>${esc(e.moneyAccount.name)}</td></tr>
<tr><td>Entered by</td><td>${esc(e.enteredBy.name)}</td></tr>
</table>${signatures}`;
  return layout(brand, 'Expense voucher', body);
}

/** Salary payment voucher (10B, internal or for the employee). */
export function salaryPaymentHtml(brand: Brand, p: SalaryPayment): string {
  const body = `
<div class="meta">Voucher No. ${esc(p.number)} · Date ${date(p.date)}${cancelled(p.status)}</div>
<table class="kv">
<tr><td>Paid to</td><td>${esc(p.employee.name)} (${esc(p.employee.code)})${p.employee.designation ? ` · ${esc(p.employee.designation)}` : ''}</td></tr>
<tr><td>Salary for</td><td>${month(p.month)}</td></tr>
<tr><td>Amount</td><td><strong>${pkr(p.amount)}</strong></td></tr>
<tr><td>Payment method</td><td>${esc(METHOD[p.method] ?? p.method)}${p.reference ? ` · Ref. ${esc(p.reference)}` : ''}</td></tr>
<tr><td>Paid from</td><td>${esc(p.moneyAccount.name)}</td></tr>
<tr><td>Entered by</td><td>${esc(p.enteredBy.name)}</td></tr>
</table>${signatures}`;
  return layout(brand, 'Salary payment voucher', body);
}

function cell(kind: string, v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'money') return esc(formatPKR(v));
  if (kind === 'percent') return `${esc(v)}%`;
  if (kind === 'date') return date(v);
  return esc(v);
}

/** Any report (11B) as a branded, printable table. Internal: only staff allowed to open the report get it. */
export function reportHtml(brand: Brand, r: Report): string {
  const num = (k: string) => (k === 'text' || k === 'date' ? '' : ' class="num"');
  const head = r.columns.map((c) => `<th${num(c.kind)}>${esc(c.label)}</th>`).join('');
  const rows = r.rows.map((row) => `<tr>${r.columns.map((c) => `<td${num(c.kind)}>${cell(c.kind, row[c.key])}</td>`).join('')}</tr>`).join('');
  const totals = r.totals ? `<tr class="total">${r.columns.map((c) => `<td${num(c.kind)}>${cell(c.kind, r.totals![c.key])}</td>`).join('')}</tr>` : '';
  const summary = r.summary.length
    ? `<table class="kv">${r.summary.map((s) => `<tr><td>${esc(s.label)}</td><td><strong>${cell(s.kind, s.value)}</strong></td></tr>`).join('')}</table>`
    : '';
  const wide = r.columns.length > 7 ? '<style>@page { size: A4 landscape; } body { font-size: 10px; } th, td { padding: 5px 6px; }</style>' : '';
  const body = `${wide}
<div class="meta">${esc(r.subtitle)} · Printed ${date(new Date().toISOString())}</div>
${summary}
<table><thead><tr>${head}</tr></thead><tbody>${rows || `<tr><td colspan="${r.columns.length}">No records for this selection.</td></tr>`}${totals}</tbody></table>
${r.notes.map((n) => `<div class="note">${esc(n)}</div>`).join('')}`;
  return layout(brand, r.title, body);
}
