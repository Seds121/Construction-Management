import { CONTRACT_TYPE_LABELS, type CustomerStatement, type Quotation, type Receipt } from '@seds/contracts';
import { fillPlaceholders, formatPKR, rupeesInWords } from '@seds/domain';
import { area, type Brand, creditHtml, date, esc, layout, para, pkr, themeCss } from './layout';

const METHOD: Record<string, string> = { cash: 'Cash', transfer: 'Bank transfer', cheque: 'Cheque' };

const QUOTE_CSS = `
  * { box-sizing: border-box; }
  body { font-family: Arial, 'Liberation Sans', 'DejaVu Sans', Helvetica, sans-serif; color: #000; font-size: 12px; line-height: 1.45; margin: 0; }
  .lh { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 14px; }
  .lh img { max-height: 46px; max-width: 150px; }
  .lh .n { font-size: 15px; font-weight: 700; }
  .lh .c { margin-left: auto; text-align: right; font-size: 10px; line-height: 1.4; }
  h1 { font-size: 14px; text-align: center; text-decoration: underline; text-transform: uppercase; margin: 6px 0 2px; }
  .sub { text-align: center; font-weight: 700; text-transform: uppercase; margin-bottom: 14px; }
  .meta { text-align: center; margin-bottom: 12px; font-size: 11px; }
  p { margin: 0 0 8px; text-align: justify; }
  .and { text-align: center; font-weight: 700; margin: 6px 0; }
  h3 { font-size: 12.5px; margin: 16px 0 6px; text-transform: uppercase; display: flex; gap: 18px; page-break-after: avoid; }
  h4 { font-size: 12px; margin: 10px 0 4px 26px; page-break-after: avoid; }
  .b1 { margin-left: 26px; }
  .b2 { margin-left: 44px; }
  ol, ul { margin: 0 0 8px; padding-left: 26px; }
  li { margin-bottom: 3px; }
  ol.lettered > li::marker { content: counter(list-item, lower-alpha) ") "; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0 10px; page-break-inside: avoid; }
  th, td { border: 1px solid #000; padding: 4px 6px; vertical-align: top; text-align: left; }
  th { font-weight: 700; background: #f2f2f2; }
  .num { text-align: right; white-space: nowrap; }
  .ctr { text-align: center; }
  tr.total td { font-weight: 700; }
  td .d { font-size: 10.5px; margin-top: 2px; }
  .words { font-style: italic; margin: 2px 0 8px; }
  table.bank { width: auto; }
  table.bank td { border: none; padding: 1px 14px 1px 0; }
  .edit { background: #fff3b0; }
  .sign { display: grid; grid-template-columns: 1fr 1fr; gap: 34px 60px; margin-top: 40px; page-break-inside: avoid; }
  .sign div { line-height: 1.7; }
  .sign .who { font-weight: 700; }
  .line { display: inline-block; min-width: 140px; border-bottom: 1px solid #000; }
  .seds-credit { margin-top: 14px; text-align: center; font-size: 9.5px; color: #555; }
  .note { margin-top: 14px; font-size: 11px; }
  .foot { margin-top: 24px; font-size: 10px; text-align: center; }
`;

/** Agreement-format documents stay black and white; the company theme only colours the letterhead and table headings. */
const quoteTheme = (brand: Brand) => themeCss(brand, (c, t) => ` .lh { border-bottom-color: ${c}; } .lh .n { color: ${c}; } th { background: ${t}; }`);

const TOKEN = /^\s*\{\{\s*(value_table|payment_schedule|bank_details)\s*\}\}\s*$/;
const plain = (v: string | null | undefined) => (v ? `${esc(formatPKR(v).replace('Rs. ', ''))}/-` : '');
/** Totals carry the currency, like the signed agreements: Rs. 875,000/-. */
const rs = (v: string | null | undefined) => (v ? `${esc(formatPKR(v))}/-` : '');
const qty = (v: string | null | undefined) => esc((v ?? '').replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\B(?=(\d{3})+(?!\d))/g, ','));
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/**
 * Quotation or agreement for the customer, laid out like the company's signed
 * labour-rate agreements: parties, numbered sections, floor-wise value table,
 * payment schedule with time line, bank details and signatures.
 * Never contains costs or margins.
 */
export function quotationHtml(brand: Brand, q: Quotation): string {
  const isArea = q.contractType === 'without_material' || q.contractType === 'with_material';
  const agreement = q.documentKind === 'agreement';
  const fill = (text: string) =>
    fillPlaceholders(text, {
      rate: q.rate,
      area: q.coveredArea,
      baseValue: q.baseValue,
      total: q.total,
      validUntil: q.validUntil,
      company: brand.name,
      customer: q.customer.name,
      location: q.location,
    });
  /** Escaped text with "[Edit: …]" placeholders highlighted so they are not missed. */
  const txt = (text: string) => esc(fill(text)).replace(/\[Edit:[^\]]*\]/g, (m) => `<span class="edit">${m}</span>`);
  const details = (text: string | null | undefined) => (text ? `<div class="d">${txt(text).replace(/\n/g, '<br>')}</div>` : '');

  // ---- value table
  const lineRows = (start: number) =>
    q.lines
      .map((l, i) => {
        const unit = l.unit ?? (l.calcType === 'fixed' ? 'Lump sum' : '');
        return `<tr><td class="ctr">${start + i}</td><td><strong>${esc(l.description)}</strong>${details(l.details)}</td><td class="ctr">${esc(unit)}</td><td class="num">${
          l.calcType === 'qty_rate' ? qty(l.qty) : ''
        }</td><td class="num">${l.calcType === 'qty_rate' ? plain(l.rate) : ''}</td><td class="num">${plain(l.amount)}</td></tr>`;
      })
      .join('');
  const discount = Number(q.discount) > 0 ? `<tr><td></td><td colspan="4">Discount</td><td class="num">-${plain(q.discount)}</td></tr>` : '';
  const words = `<div class="words">${esc(rupeesInWords(q.total))}</div>`;
  let valueTable: string;
  if (isArea && q.floors.length) {
    const floors = `<table><thead><tr><th>FLOOR</th><th class="num">AREA (SFT)</th><th class="num">RATE / SFT</th><th class="num">AMOUNT (Rs.)</th></tr></thead><tbody>${q.floors
      .map((f) => `<tr><td>${esc(f.description)}</td><td class="num">${qty(f.area)}</td><td class="num">${qty(f.rate ?? q.rate)}</td><td class="num">${plain(f.amount)}</td></tr>`)
      .join('')}<tr class="total"><td>TOTAL</td><td class="num">${qty(q.coveredArea)}</td><td class="num">${
      q.floors.every((f) => !f.rate) ? qty(q.rate) : ''
    }</td><td class="num">${rs(q.baseValue)}</td></tr></tbody></table>`;
    const extras = q.lines.length
      ? `<table><thead><tr><th>#</th><th>Additional work</th><th>Unit</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount (Rs.)</th></tr></thead><tbody>${lineRows(1)}${discount}<tr class="total"><td></td><td colspan="4">TOTAL CONTRACT VALUE</td><td class="num">${rs(q.total)}</td></tr></tbody></table>`
      : discount
        ? `<table><tbody>${discount}<tr class="total"><td></td><td colspan="4">TOTAL CONTRACT VALUE</td><td class="num">${rs(q.total)}</td></tr></tbody></table>`
        : '';
    valueTable = floors + extras + words;
  } else {
    const hasBase = isArea || Number(q.baseValue) > 0;
    const base = hasBase
      ? `<tr><td class="ctr">1</td><td><strong>${esc(CONTRACT_TYPE_LABELS[q.contractType])} construction</strong>${
          isArea ? `<div class="d">${area(q.coveredArea)} x ${pkr(q.rate)}</div>` : ''
        }${details(q.baseDescription)}</td>${
          isArea ? `<td class="ctr">SFT</td><td class="num">${qty(q.coveredArea)}</td><td class="num">${plain(q.rate)}</td>` : '<td class="ctr">Lump sum</td><td></td><td></td>'
        }<td class="num">${plain(q.baseValue)}</td></tr>`
      : '';
    valueTable = `<table><thead><tr><th>#</th><th>Description of work</th><th>Unit</th><th class="num">Qty / Area</th><th class="num">Rate</th><th class="num">Amount (Rs.)</th></tr></thead><tbody>${base}${lineRows(
      hasBase ? 2 : 1,
    )}${discount}<tr class="total"><td></td><td colspan="4">TOTAL</td><td class="num">${rs(q.total)}</td></tr></tbody></table>${words}`;
  }

  // ---- short quotation: the cost, extra-rate items and what the rate includes. The agreement carries the full terms.
  if (!agreement) {
    const contact = [brand.address, brand.phones.join(' · '), brand.email].filter(Boolean).map(esc).join('<br>');
    const lines = (text: string | null | undefined) => (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    const extras = lines(q.extraItems).map((l) => l.split('|').map((x) => x.trim()));
    const extraTable = extras.length
      ? `<table><thead><tr><th>Item</th><th>Unit</th><th class="num">Rate (Rs.)</th></tr></thead><tbody>${extras
          .map((x) =>
            x.length >= 3
              ? `<tr><td>${txt(x[0]!)}</td><td>${txt(x[1]!)}</td><td class="num">${/^\d+(\.\d+)?$/.test(x[2]!.replace(/,/g, '')) ? plain(x[2]!.replace(/,/g, '')) : txt(x[2]!)}</td></tr>`
              : `<tr><td colspan="3">${txt(x.join(' '))}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : '';
    const included = lines(q.includedInRate);
    const includedHtml = included.length ? `<ul>${included.map((l) => `<li>${txt(l)}</li>`).join('')}</ul>` : q.baseDescription ? `<p>${txt(q.baseDescription)}</p>` : '';
    let k = 0;
    const part = (heading: string, html: string) => (html ? `<h3><span>${++k}</span><span>${heading}</span></h3><div class="b1">${html}</div>` : '');
    const work = q.baseDescription ? lines(q.baseDescription)[0] : isArea ? `${CONTRACT_TYPE_LABELS[q.contractType]} construction` : null;
    return `<!doctype html><html><head><meta charset="utf-8"><title>Quotation ${esc(q.number)} · ${esc(brand.name)}</title><style>${QUOTE_CSS}${quoteTheme(brand)}
  table.kv { width: 100%; margin-bottom: 10px; page-break-inside: avoid; } table.kv td { border: none; padding: 2px 0; } table.kv td:first-child { width: 120px; font-weight: 700; }
</style></head><body>
<div class="lh">${brand.logoDataUrl ? `<img src="${esc(brand.logoDataUrl)}" alt="">` : ''}<div class="n">${esc(brand.name)}</div><div class="c">${contact}</div></div>
<h1>Quotation</h1>
<table class="kv"><tbody>
<tr><td>Quotation No.</td><td>${esc(q.number)}${q.version > 1 ? ` (revision ${q.version})` : ''} · Date ${date(q.createdAt)}${q.validUntil ? ` · Valid until ${date(q.validUntil)}` : ''}</td></tr>
<tr><td>To</td><td>${esc(q.customer.name)}</td></tr>
<tr><td>Project</td><td>${esc(q.location)}</td></tr>
${work ? `<tr><td>Work</td><td>${txt(work)}</td></tr>` : ''}
</tbody></table>
${part('Cost', valueTable)}
${part('Extra items (if required, charged separately)', extraTable)}
${part('Included in the rate', includedHtml)}
<p class="note">${q.validUntil ? `Rates are valid until ${date(q.validUntil)}. ` : ''}The full scope, terms and conditions are given in the agreement on confirmation.</p>
${brand.documentFooter ? `<div class="foot">${para(brand.documentFooter)}</div>` : ''}
</body></html>`;
  }

  // ---- payment schedule with cumulative time line
  let elapsed = 0;
  let timed = true;
  const scheduleRows = q.paymentSchedule.map((m, i) => {
    if (m.days === null) timed = false;
    else elapsed += m.days;
    const line = !timed ? '' : elapsed === 0 ? 'To' : `To+${elapsed} days`;
    return `<tr><td class="ctr">${i + 1}</td><td>${txt(m.milestone)}</td><td class="num">${plain(m.amount)}</td><td class="ctr">${m.days ?? ''}</td><td class="ctr">${line}</td></tr>`;
  });
  const totalDays = q.paymentSchedule.reduce((a, m) => a + (m.days ?? 0), 0);
  const scheduleTable = q.paymentSchedule.length
    ? `<table><thead><tr><th class="ctr">S.#</th><th>Description of work payment</th><th class="num">Amount in Rs.</th><th class="ctr">Estimated days</th><th class="ctr">Time line</th></tr></thead><tbody>${scheduleRows.join(
        '',
      )}<tr class="total"><td></td><td>Total</td><td class="num">${rs(
        q.paymentSchedule.reduce((a, m) => a + Number(m.amount), 0).toFixed(2),
      )}</td><td class="ctr">${totalDays ? `${totalDays} days` : ''}</td><td></td></tr></tbody></table>`
    : '';

  // ---- bank details
  const bankLines = (brand.bankDetails ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const bankTable = bankLines.length
    ? `<table class="bank"><tbody>${bankLines
        .map((l) => {
          const at = l.indexOf(':');
          return at > 0 ? `<tr><td>${esc(l.slice(0, at).trim())}</td><td><strong>${esc(l.slice(at + 1).trim())}</strong></td></tr>` : `<tr><td colspan="2">${esc(l)}</td></tr>`;
        })
        .join('')}</tbody></table>`
    : '<p>……</p>';
  const blocks: Record<string, string> = { value_table: valueTable, payment_schedule: scheduleTable, bank_details: bankTable };
  const allBodies = q.sections.map((x) => x.body).join('\n');
  const used = (name: string) => new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`).test(allBodies);

  // ---- sections
  const renderBody = (body: string, style: string) => {
    const out: string[] = [];
    let items: string[] = [];
    let count = 0;
    const flush = () => {
      if (!items.length) return;
      if (style === 'paragraph') out.push(items.map((x) => `<p>${x}</p>`).join(''));
      else if (style === 'bullets') out.push(`<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`);
      else out.push(`<ol class="${style}" start="${count - items.length + 1}">${items.map((x) => `<li>${x}</li>`).join('')}</ol>`);
      items = [];
    };
    for (const raw of body.split('\n')) {
      const token = TOKEN.exec(raw);
      if (token) {
        flush();
        out.push(blocks[token[1]!] ?? '');
      } else if (raw.trim()) {
        items.push(txt(raw.trim()));
        count++;
      }
    }
    flush();
    return out.join('');
  };
  // Numbering follows the order of rendering: the value block first when no section places it.
  let n = 0;
  const numberedSection = (heading: string, html: string) => {
    n++;
    return `<h3><span>${n}</span><span>${heading}</span></h3><div class="b1">${html}</div>`;
  };
  const first = used('value_table') ? '' : numberedSection('Contract value', `${isArea && q.floors.length && !q.sections.length ? details(q.baseDescription) : ''}${valueTable}`);
  const middle = q.sections
    .map((x) => (x.level === 2 ? `<h4>${txt(x.heading)}</h4><div class="b2">${renderBody(x.body, x.style)}</div>` : numberedSection(txt(x.heading), renderBody(x.body, x.style))))
    .join('');
  const last = [
    !used('payment_schedule') && scheduleTable ? numberedSection('Schedule of payments', scheduleTable) : '',
    q.terms ? numberedSection(q.sections.length ? 'Other terms' : 'Terms and conditions', `<p>${txt(q.terms).replace(/\n/g, '<br>')}</p>`) : '',
    !used('bank_details') && bankLines.length ? numberedSection('Bank details', bankTable) : '',
  ].join('');
  const numbered = first + middle + last;

  // ---- parties
  const c = q.customer;
  const created = new Date(q.createdAt);
  const month = created.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }).toUpperCase();
  const clientPara = `<strong>${esc(c.name)}</strong>${c.relation ? ` ${esc(c.relation)}` : ''}, possessing CNIC # ${esc(c.cnic ?? '……')}, owner of ${esc(q.location)} (hereinafter called the client or the First Party)`;
  const company = brand.agreementParty
    ? txt(brand.agreementParty)
    : `<strong>${esc(brand.name)}</strong>${brand.address ? `, having address ${esc(brand.address)}` : ''}`;
  const parties = agreement
    ? `<p>This agreement is being made on the ${ordinal(created.getUTCDate())} day of ${esc(month)}, ${created.getUTCFullYear()} between:</p>
<p>${clientPara}</p><div class="and">and</div>
<p>${company} (hereinafter called the company or the Second Party), and both parties are collectively hereinafter referred to as the “parties”.</p>
<p>The agreement encompasses the following terms and conditions:</p>`
    : `<p><strong>To:</strong> ${clientPara.replace(' (hereinafter called the client or the First Party)', '')}.</p>
<p><strong>From:</strong> ${company}.</p>
<p>We are pleased to quote for the following work on the terms and conditions below.</p>`;

  const defaultTitle = agreement ? `Agreement for construction of house for residence ${c.name}` : 'Quotation';
  const title = esc(fill(q.documentTitle || defaultTitle));
  const contact = [brand.address, brand.phones.join(' · '), brand.email].filter(Boolean).map(esc).join('<br>');
  const witness = (k: number) => `<div><span class="who">Witness-${k}</span><br>Name: <span class="line"></span><br>CNIC: <span class="line"></span><br>PH: <span class="line"></span></div>`;
  const sign = `<div class="sign">
<div><span class="who">Client.</span><br>${esc(c.name)}<br>CNIC: ${c.cnic ? esc(c.cnic) : '<span class="line"></span>'}<br>Signature: <span class="line"></span></div>
<div><span class="who">${agreement ? 'Contractor.' : `For ${esc(brand.name)}`}</span><br>${esc(brand.signatoryName ?? (agreement ? brand.name : ''))}<br>${
    brand.signatoryCnic ? `CNIC: ${esc(brand.signatoryCnic)}<br>` : agreement ? 'CNIC: <span class="line"></span><br>' : ''
  }${brand.signatoryPhone ? `(${esc(brand.signatoryPhone)})<br>` : ''}Signature: <span class="line"></span></div>
${agreement ? witness(1) + witness(2) : ''}</div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>${title} · ${esc(brand.name)}</title><style>${QUOTE_CSS}${quoteTheme(brand)}</style></head><body>
<div class="lh">${brand.logoDataUrl ? `<img src="${esc(brand.logoDataUrl)}" alt="">` : ''}<div class="n">${esc(brand.name)}</div><div class="c">${contact}</div></div>
<h1>${title}</h1>
<div class="sub">${esc(q.location)}</div>
<div class="meta">${agreement ? 'Ref' : 'Quotation'} No. ${esc(q.number)}${q.version > 1 ? ` (revision ${q.version})` : ''} · Date ${date(q.createdAt)}${
    q.validUntil ? ` · Valid until ${date(q.validUntil)}` : ''
  }</div>
${parties}
${numbered}
${sign}
${brand.documentFooter ? `<div class="foot">${para(brand.documentFooter)}</div>` : ''}
${creditHtml()}
</body></html>`;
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
