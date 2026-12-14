import { CONTRACT_TYPE_LABELS, type CustomerStatement, type Quotation, type Receipt } from '@seds/contracts';
import { area, type Brand, date, esc, layout, para, pkr } from './layout';

const METHOD: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', cheque: 'Cheque' };

/** Quotation for the customer. Never contains costs or margins. */
export function quotationHtml(brand: Brand, q: Quotation): string {
  const isArea = q.contractType === 'without_material' || q.contractType === 'with_material';
  const baseRow = isArea
    ? `<tr><td>${esc(CONTRACT_TYPE_LABELS[q.contractType])} construction</td><td>${area(q.coveredArea)} x ${pkr(q.rate)}</td><td class="num">${pkr(q.baseValue)}</td></tr>`
    : `<tr><td>${esc(CONTRACT_TYPE_LABELS[q.contractType])} construction</td><td>Fixed</td><td class="num">${pkr(q.baseValue)}</td></tr>`;
  const lines = q.lines
    .map(
      (l) =>
        `<tr><td>${esc(l.description)}</td><td>${l.calcType === 'qty_rate' ? `${esc(l.qty)} x ${pkr(l.rate)}` : 'Fixed'}</td><td class="num">${pkr(l.amount)}</td></tr>`,
    )
    .join('');
  const discount = Number(q.discount) > 0 ? `<tr><td>Discount</td><td></td><td class="num">-${pkr(q.discount)}</td></tr>` : '';
  const body = `
<div class="meta">No. ${esc(q.number)}${q.version > 1 ? ` (revision ${q.version})` : ''} · Date ${date(q.createdAt)}${
    q.validUntil ? ` · Valid until ${date(q.validUntil)}` : ''
  }</div>
<table class="kv"><tr><td>Customer</td><td>${esc(q.customer.name)} (${esc(q.customer.code)})</td></tr>
<tr><td>Project location</td><td>${esc(q.location)}</td></tr>
<tr><td>Contract type</td><td>${esc(CONTRACT_TYPE_LABELS[q.contractType])}</td></tr>
${isArea ? `<tr><td>Covered area</td><td>${area(q.coveredArea)}</td></tr>` : ''}</table>
<table><thead><tr><th>Description</th><th>Calculation</th><th class="num">PKR</th></tr></thead>
<tbody>${baseRow}${lines}${discount}<tr class="total"><td>Total quotation</td><td></td><td class="num">${pkr(q.total)}</td></tr></tbody></table>
${q.terms ? `<h2>Terms</h2><div class="note">${para(q.terms)}</div>` : ''}`;
  return layout(brand, 'Quotation', body, { showBank: true });
}

/** Payment receipt for one client payment. */
export function receiptHtml(brand: Brand, r: Receipt): string {
  const allocs = r.allocations.length
    ? `<table><thead><tr><th>Applied to stage</th><th class="num">PKR</th></tr></thead><tbody>${r.allocations
        .map((a) => `<tr><td>${esc(a.stageName)}</td><td class="num">${pkr(a.amount)}</td></tr>`)
        .join('')}${Number(r.unallocated) > 0 ? `<tr><td>Advance (not yet applied)</td><td class="num">${pkr(r.unallocated)}</td></tr>` : ''}</tbody></table>`
    : '';
  const body = `
<div class="meta">Receipt No. ${esc(r.number)} · Date ${date(r.date)} ${r.status === 'reversed' ? '<span class="stamp">Cancelled</span>' : ''}</div>
<table class="kv">
<tr><td>Received from</td><td>${esc(r.customer.name)} (${esc(r.customer.code)})</td></tr>
<tr><td>Project</td><td>${esc(r.project.name)} (${esc(r.project.code)})</td></tr>
<tr><td>Amount</td><td><strong>${pkr(r.amount)}</strong></td></tr>
<tr><td>Payment method</td><td>${esc(METHOD[r.method] ?? r.method)}${r.reference ? ` · Ref. ${esc(r.reference)}` : ''}</td></tr>
${r.description ? `<tr><td>Description</td><td>${esc(r.description)}</td></tr>` : ''}
<tr><td>Received by</td><td>${esc(r.enteredBy.name)}</td></tr>
</table>${allocs}`;
  return layout(brand, 'Payment receipt', body);
}

/**
 * Client payment statement (requirements 05B). Contains the contract value,
 * dated payments, total received and remaining balance only.
 */
export function statementHtml(brand: Brand, s: CustomerStatement): string {
  const variations = s.contract.variations.length
    ? `<h2>Contract changes</h2><table><thead><tr><th>Date</th><th>Description</th><th class="num">PKR</th></tr></thead><tbody>${s.contract.variations
        .map((v) => `<tr><td>${date(v.date)}</td><td>${esc(v.description)}</td><td class="num">${v.kind === 'reduction' ? '-' : '+'}${pkr(v.amount)}</td></tr>`)
        .join('')}</tbody></table>`
    : '';
  const body = `
<div class="meta">Statement date ${date(s.statementDate)}</div>
<table class="kv">
<tr><td>Customer</td><td>${esc(s.customer.name)}</td></tr>
<tr><td>Project</td><td>${esc(s.project.name)}</td></tr>
<tr><td>Contract</td><td>${esc(CONTRACT_TYPE_LABELS[s.contract.contractType])}</td></tr>
${s.contract.coveredArea ? `<tr><td>Covered area</td><td>${area(s.contract.coveredArea)}</td></tr>` : ''}
<tr><td>Contract value</td><td><strong>${pkr(s.contract.contractValue)}</strong>${
    s.contract.contractValue !== s.contract.originalValue ? ` (original ${pkr(s.contract.originalValue)})` : ''
  }</td></tr>
</table>${variations}
<table><thead><tr><th>Date</th><th>Payment description</th><th>Receipt</th><th class="num">Amount (PKR)</th></tr></thead><tbody>
${s.payments.map((p) => `<tr><td>${date(p.date)}</td><td>${esc(p.description)}</td><td>${esc(p.receiptNumber)}</td><td class="num">${pkr(p.amount)}</td></tr>`).join('')}
<tr class="total"><td></td><td>Total received</td><td></td><td class="num">${pkr(s.totalReceived)}</td></tr>
<tr class="total"><td></td><td>Remaining balance</td><td></td><td class="num">${pkr(s.remainingBalance)}</td></tr>
</tbody></table>`;
  return layout(brand, 'Client payment statement', body, { showBank: true });
}
