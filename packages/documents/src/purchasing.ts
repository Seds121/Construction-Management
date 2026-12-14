import { type SupplierPayment, type SupplierStatement, type TeamPayment } from '@seds/contracts';
import { type Brand, date, esc, layout, pkr } from './layout';

const METHOD: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', cheque: 'Cheque' };
const cancelled = (s: string) => (s === 'reversed' ? ' <span class="stamp">Cancelled</span>' : '');
const signatures = `<table style="margin-top:46px"><tr><td style="border:0;border-top:1px solid #9aa5b1;width:40%">Paid by</td><td style="border:0"></td><td style="border:0;border-top:1px solid #9aa5b1;width:40%">Received by</td></tr></table>`;

/** Team payment voucher (requirements 07B): team, project, work reference, date, amount, method and who entered it. */
export function teamPaymentHtml(brand: Brand, p: TeamPayment): string {
  const body = `
<div class="meta">Voucher No. ${esc(p.number)} · Date ${date(p.date)}${cancelled(p.status)}</div>
<table class="kv">
<tr><td>Paid to</td><td>${esc(p.team.name)} (${esc(p.team.code)})</td></tr>
<tr><td>Project</td><td>${esc(p.project.name)} (${esc(p.project.code)})</td></tr>
${p.workReference ? `<tr><td>Work reference</td><td>${esc(p.workReference)}</td></tr>` : ''}
<tr><td>Amount</td><td><strong>${pkr(p.amount)}</strong></td></tr>
${Number(p.advance) > 0 ? `<tr><td>Of which advance</td><td>${pkr(p.advance)}</td></tr>` : ''}
<tr><td>Payment method</td><td>${esc(METHOD[p.method] ?? p.method)}${p.reference ? ` · Ref. ${esc(p.reference)}` : ''}</td></tr>
<tr><td>Paid from</td><td>${esc(p.moneyAccount.name)}</td></tr>
<tr><td>Entered by</td><td>${esc(p.enteredBy.name)}</td></tr>
</table>${signatures}`;
  return layout(brand, 'Team payment voucher', body);
}

/** Supplier payment voucher with the invoices it settles. */
export function supplierPaymentHtml(brand: Brand, p: SupplierPayment): string {
  const rows = p.allocations
    .map((a) => `<tr><td>${esc(a.invoiceNumber)}${a.invoiceRef ? ` (Inv. ${esc(a.invoiceRef)})` : ''}</td><td>${esc(a.project.name)}</td><td class="num">${pkr(a.amount)}</td></tr>`)
    .join('');
  const advance = Number(p.unallocated) > 0 ? `<tr><td>Advance (not yet applied)</td><td></td><td class="num">${pkr(p.unallocated)}</td></tr>` : '';
  const body = `
<div class="meta">Voucher No. ${esc(p.number)} · Date ${date(p.date)}${cancelled(p.status)}</div>
<table class="kv">
<tr><td>Paid to</td><td>${esc(p.supplier.name)} (${esc(p.supplier.code)})</td></tr>
<tr><td>Amount</td><td><strong>${pkr(p.amount)}</strong></td></tr>
<tr><td>Payment method</td><td>${esc(METHOD[p.method] ?? p.method)}${p.reference ? ` · Ref. ${esc(p.reference)}` : ''}</td></tr>
<tr><td>Paid from</td><td>${esc(p.moneyAccount.name)}</td></tr>
<tr><td>Entered by</td><td>${esc(p.enteredBy.name)}</td></tr>
</table>
${rows || advance ? `<table><thead><tr><th>Invoice</th><th>Project</th><th class="num">PKR</th></tr></thead><tbody>${rows}${advance}</tbody></table>` : ''}${signatures}`;
  return layout(brand, 'Supplier payment voucher', body);
}

/** Supplier purchase and payment statement with a running balance. */
export function supplierStatementHtml(brand: Brand, s: SupplierStatement): string {
  const period = s.from || s.to ? `Period ${s.from ? date(s.from) : 'start'} to ${s.to ? date(s.to) : 'today'}` : 'All transactions';
  const body = `
<div class="meta">${esc(s.supplier.name)} (${esc(s.supplier.code)}) · ${period}</div>
<table><thead><tr><th>Date</th><th>Reference</th><th>Project</th><th>Description</th><th class="num">Purchases</th><th class="num">Payments / returns</th><th class="num">Balance</th></tr></thead><tbody>
${s.rows
  .map(
    (r) =>
      `<tr><td>${date(r.date)}</td><td>${esc(r.reference)}</td><td>${esc(r.project?.name ?? '')}</td><td>${esc(r.description)}</td><td class="num">${Number(r.credit) ? pkr(r.credit) : ''}</td><td class="num">${Number(r.debit) ? pkr(r.debit) : ''}</td><td class="num">${pkr(r.balance)}</td></tr>`,
  )
  .join('')}
</tbody></table>
<table class="kv">
<tr><td>Total purchases</td><td>${pkr(s.balance.purchases)}</td></tr>
${Number(s.balance.returns) ? `<tr><td>Returns</td><td>${pkr(s.balance.returns)}</td></tr>` : ''}
<tr><td>Total payments</td><td>${pkr(s.balance.paid)}</td></tr>
<tr><td>Outstanding</td><td><strong>${pkr(s.balance.outstanding)}</strong></td></tr>
${Number(s.balance.advance) ? `<tr><td>Advance held</td><td>${pkr(s.balance.advance)}</td></tr>` : ''}
</table>`;
  return layout(brand, 'Supplier statement', body);
}
