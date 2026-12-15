import { formatPKR } from '@seds/domain';

/**
 * Branded document layout. Every customer- or party-facing document is built
 * from the issuing company's own profile, so an MZS document can only ever
 * carry MZS branding. Rendered to PDF by headless Chromium in the API.
 */
export interface Brand {
  name: string;
  /** data: URL (embedded so the PDF renderer needs no network access), or null. */
  logoDataUrl: string | null;
  address: string | null;
  phones: string[];
  email: string | null;
  bankDetails: string | null;
  documentFooter: string | null;
  /** Agreement wording for the company party; null falls back to name + address. */
  agreementParty?: string | null;
  signatoryName?: string | null;
  signatoryCnic?: string | null;
  signatoryPhone?: string | null;
  /** Company theme colour for headings and rules (#rrggbb); null keeps the standard document colours. */
  themeColor?: string | null;
}

/** Software credit printed on every document. */
export const SEDS_CREDIT = 'seds.pk · 051-8449970';
export const creditHtml = () => `<div class="seds-credit">Powered by ${esc(SEDS_CREDIT)}</div>`;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Multi-line user text, escaped, with line breaks kept. */
export function para(value: string | null | undefined): string {
  return esc(value ?? '').replace(/\n/g, '<br>');
}

export const pkr = (v: string | null | undefined) => (v === null || v === undefined ? '' : esc(formatPKR(v)));

export function date(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return esc(d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }));
}

export function area(v: string | null | undefined): string {
  if (!v) return '';
  const n = v.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  return `${esc(n.replace(/\B(?=(\d{3})+(?!\d))/g, ','))} sq. ft.`;
}

const CSS = `
  :root { --doc: #1f4e79; --doc-tint: #f0f4f8; }
  * { box-sizing: border-box; }
  body { font-family: 'Helvetica Neue', Arial, sans-serif; color: #1f2933; font-size: 12px; margin: 0; }
  .page { padding: 32px 40px; }
  header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid var(--doc); padding-bottom: 14px; }
  header .brand { display: flex; gap: 14px; align-items: center; }
  header img { max-height: 64px; max-width: 160px; }
  header h1 { font-size: 20px; margin: 0; color: var(--doc); }
  header .contact { color: #52606d; font-size: 11px; line-height: 1.5; text-align: right; }
  h2 { font-size: 15px; letter-spacing: .06em; text-transform: uppercase; margin: 22px 0 4px; color: var(--doc); }
  .meta { color: #52606d; margin-bottom: 14px; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0; }
  th, td { padding: 7px 8px; border-bottom: 1px solid #d9e2ec; text-align: left; vertical-align: top; }
  th { background: var(--doc-tint); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: #334e68; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  tr.total td { font-weight: 700; border-top: 2px solid var(--doc); border-bottom: none; }
  .kv td:first-child { width: 38%; color: #52606d; }
  .note { color: #52606d; font-size: 11px; margin-top: 18px; line-height: 1.5; }
  .stamp { display: inline-block; padding: 2px 8px; border: 2px solid #b42318; color: #b42318; font-weight: 700; text-transform: uppercase; }
  .seds-credit { margin-top: 8px; text-align: center; font-size: 9.5px; color: #7b8794; }
  footer { margin-top: 28px; border-top: 1px solid #d9e2ec; padding-top: 10px; color: #52606d; font-size: 10px; line-height: 1.5; }
`;

const HEX = /^#[0-9a-f]{6}$/i;

/** Tints a #rrggbb colour toward white (amount 0 to 1). */
function tint(hex: string, amount: number): string {
  return `#${[1, 3, 5]
    .map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16);
      return Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0');
    })
    .join('')}`;
}

/** The company theme colour, when one is set and valid. */
export const themeColor = (brand: Brand) => (brand.themeColor && HEX.test(brand.themeColor) ? brand.themeColor : null);

/** CSS that recolours a document in the company theme; empty without one. */
export function themeCss(brand: Brand, extra: (c: string, t: string) => string = () => ''): string {
  const c = themeColor(brand);
  if (!c) return '';
  const t = tint(c, 0.9);
  return `:root { --doc: ${c}; --doc-tint: ${t}; }${extra(c, t)}`;
}

export function layout(brand: Brand, title: string, body: string, opts: { showBank?: boolean } = {}): string {
  const contact = [brand.address, brand.phones.join(' · '), brand.email].filter(Boolean).map(esc).join('<br>');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)} · ${esc(brand.name)}</title><style>${CSS}${themeCss(brand)}</style></head>
<body><div class="page">
<header><div class="brand">${brand.logoDataUrl ? `<img src="${esc(brand.logoDataUrl)}" alt="">` : ''}<h1>${esc(brand.name)}</h1></div>
<div class="contact">${contact}</div></header>
<h2>${esc(title)}</h2>
${body}
<footer>${opts.showBank && brand.bankDetails ? `<div><strong>Bank details:</strong> ${para(brand.bankDetails)}</div>` : ''}${
    brand.documentFooter ? `<div>${para(brand.documentFooter)}</div>` : ''
  }${creditHtml()}</footer>
</div></body></html>`;
}
