import { CONTRACT_TYPE_LABELS, type CustomerStatement, type Quotation, type Receipt } from '@seds/contracts';
import { fillPlaceholders, rupeesInWords } from '@seds/domain';
import { area, type Brand, date, esc, layout, para, pkr } from './layout';

const METHOD: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', cheque: 'Cheque' };

const QUOTE_CSS = `<style>
  .q-items td .d { color: #52606d; font-size: 10.5px; margin-top: 3px; line-height: 1.45; }
  .q-items td.c { white-space: nowrap; }
  .words { font-style: italic; color: #334e68; margin: 4px 0 8px; }
  .q-section { margin-top: 12px; page-break-inside: avoid; }
  .q-section h3 { font-size: 12.5px; margin: 0 0 4px; color: #1f4e79; }
  .q-section div { line-height: 1.55; }
  .sign { display: flex; gap: 40px; margin-top: 36px; page-break-inside: avoid; }
  .sign div { flex: 1; border-top: 1px solid #52606d; padding-top: 6px; color: #52606d; font-size: 11px; line-height: 1.8; }
</style>`;

/** Quotation for the customer: detailed work items, scope sections, payment schedule. Never contains costs or margins. */
export function quotationHtml(brand: Brand, q: Quotation): string {
  const isArea = q.contractType === 'without_material' || q.contractType === 'with_material';
  const fill = (text: string) =>
    fillPlaceholders(text, { rate: q.rate, area: q.coveredArea, baseValue: q.baseValue, total: q.total, validUntil: q.validUntil, company: brand.name });
  const details = (text: string | null | undefined) => (text ? `<div class="d">${para(fill(text))}</div>` : '');
  let n = 0;
  const rows: string[] = [];
  if (isArea || Number(q.baseValue) > 0) {
    n++;
    rows.push(
      `<tr><td>${n}</td><td><strong>${esc(CONTRACT_TYPE_LABELS[q.contractType])} construction</strong>${
        isArea ? `<div class="d">${area(q.coveredArea)} x ${pkr(q.rate)}</div>` : ''
      }${details(q.baseDescription)}</td>${
        isArea ? `<td class="c">SFT</td><td class="num">${area(q.coveredArea).replace(' sq. ft.', '')}</td><td class="num">${pkr(q.rate)}</td>` : '<td class="c">Lump sum</td><td></td><td></td>'
      }<td class="num">${pkr(q.baseValue)}</td></tr>`,
    );
  }
  for (const l of q.lines) {
    n++;
    const unit = l.unit ?? (l.calcType === 'fixed' ? 'Lump sum' : '');
    rows.push(
      `<tr><td>${n}</td><td><strong>${esc(l.description)}</strong>${details(l.details)}</td><td class="c">${esc(unit)}</td><td class="num">${
        l.calcType === 'qty_rate' ? esc(l.qty?.replace(/\.0+$/, '')) : ''
      }</td><td class="num">${l.calcType === 'qty_rate' ? pkr(l.rate) : ''}</td><td class="num">${pkr(l.amount)}</td></tr>`,
    );
  }
  const discount = Number(q.discount) > 0 ? `<tr><td></td><td>Discount</td><td></td><td></td><td></td><td class="num">-${pkr(q.discount)}</td></tr>` : '';
  const schedule = q.paymentSchedule.length
    ? `<h2>Payment schedule</h2><table><thead><tr><th>#</th><th>Milestone</th><th class="num">%</th><th class="num">Amount (PKR)</th></tr></thead><tbody>${q.paymentSchedule
        .map((m, i) => `<tr><td>${i + 1}</td><td>${esc(m.milestone)}</td><td class="num">${esc(m.percent.replace(/\.0+$/, ''))}%</td><td class="num">${pkr(m.amount)}</td></tr>`)
        .join('')}<tr class="total"><td></td><td>Total${Number(q.baseValue) > 0 && q.lines.length ? ' (main work)' : ''}</td><td class="num">100%</td><td class="num">${pkr(
        q.paymentSchedule.reduce((a, m) => a + Number(m.amount), 0).toFixed(2),
      )}</td></tr></tbody></table>`
    : '';
  const sections = q.sections.map((s, i) => `<div class="q-section"><h3>${i + 1}. ${esc(s.heading)}</h3><div>${para(fill(s.body))}</div></div>`).join('');
  const body = `${QUOTE_CSS}
<div class="meta">No. ${esc(q.number)}${q.version > 1 ? ` (revision ${q.version})` : ''} · Date ${date(q.createdAt)}${
    q.validUntil ? ` · Valid until ${date(q.validUntil)}` : ''
  }</div>
<table class="kv"><tr><td>Customer</td><td>${esc(q.customer.name)} (${esc(q.customer.code)})</td></tr>
<tr><td>Project location</td><td>${esc(q.location)}</td></tr>
<tr><td>Contract type</td><td>${esc(CONTRACT_TYPE_LABELS[q.contractType])}</td></tr>
${isArea ? `<tr><td>Covered area</td><td>${area(q.coveredArea)}</td></tr><tr><td>Rate</td><td>${pkr(q.rate)} per sq. ft.</td></tr>` : ''}</table>
<h2>Bill of quantities</h2>
<table class="q-items"><thead><tr><th>#</th><th>Description of work</th><th>Unit</th><th class="num">Qty / Area</th><th class="num">Rate</th><th class="num">Amount (PKR)</th></tr></thead>
<tbody>${rows.join('')}${discount}<tr class="total"><td></td><td>Total quotation</td><td></td><td></td><td></td><td class="num">${pkr(q.total)}</td></tr></tbody></table>
<div class="words">${esc(rupeesInWords(q.total))}</div>
${schedule}
${sections ? `<h2>Scope, terms and conditions</h2>${sections}` : ''}
${q.terms ? `<h2>${q.sections.length ? 'Other terms' : 'Terms'}</h2><div class="note">${para(fill(q.terms))}</div>` : ''}
<div class="sign"><div>Customer<br>Name: ${esc(q.customer.name)}<br>Signature:<br>Date:</div><div>For ${esc(brand.name)}<br>Name:<br>Signature:<br>Date:</div></div>`;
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
