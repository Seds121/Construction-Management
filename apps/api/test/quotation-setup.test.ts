/**
 * Detailed quotations: work-item catalog, terms and conditions library,
 * agreement templates (grey structure, red structure, finishes from one base),
 * the agreement-format document and the optional AI draft assistant.
 */
import type { INestApplication } from '@nestjs/common';
import type { AiQuotationResult, Quotation, QuotationDraft, QuoteSetup } from '@seds/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AiChoice, QuoteAiService } from '../src/sales/quote-ai.service';
import { ADMIN_URL, APP_URL, TEST_DB } from './env';
import { client, createCompany, createTestApp, login, loginPlatform } from './harness';

let app: INestApplication;
let hs: { company: { id: string; name: string }; token: string };
let mzs: { company: { id: string; name: string }; token: string };
let setup: QuoteSetup;
let customerId: string;

const tpl = (name: string) => setup.templates.find((t) => t.name === name)!;
const grey = () => tpl('Grey structure (labour rate)');
const red = () => tpl('Red structure (labour rate)');
const finishes = () => tpl('Finishes (labour rate, everything included)');
const compose = async (body: object) => {
  const res = await client(app, hs.token).post('/quotation-setup/compose', body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as QuotationDraft;
};
const section = (d: QuotationDraft, heading: string) => d.sections.find((s) => s.heading === heading);
const item = (name: string) => setup.items.find((i) => i.name === name)!;

beforeAll(async () => {
  app = await createTestApp();
  const platform = (await loginPlatform(app)).accessToken;
  hs = await createCompany(app, platform, { name: 'Home Solution QS', email: 'owner@hs-qs.test' });
  mzs = await createCompany(app, platform, { name: 'MZS QS', email: 'owner@mzs-qs.test' });
  // Synthetic identity details only.
  customerId = (await client(app, hs.token).post('/customers', { name: 'Mr. Client', phone: '0300-1111111', relation: 'S/o Mr. Parent', cnic: '00000-0000000-1' })).body.id;
});

afterAll(async () => {
  await app?.close();
});

describe('quotation setup', () => {
  it('gives each company the three agreement templates once', async () => {
    const res = await client(app, hs.token).get('/quotation-setup');
    expect(res.status).toBe(200);
    setup = res.body;
    expect(setup.templates.map((t) => t.name).sort()).toEqual(['Finishes (labour rate, everything included)', 'Grey structure (labour rate)', 'Red structure (labour rate)']);
    expect(grey()).toMatchObject({ defaultRate: '520.00', documentKind: 'agreement', floors: ['Ground Floor', 'First Floor', 'Mumty'] });
    // Rates the agreements do not state are left empty, never guessed.
    expect(red().defaultRate).toBeNull();
    expect(finishes().defaultRate).toBeNull();
    expect(grey().paymentSchedule.map((m) => [m.percent, m.days])).toEqual([
      ['17.14', 0],
      ['11.43', 15],
      ['22.86', 25],
      ['17.14', 20],
      ['22.86', 15],
      ['8.57', 15],
    ]);
    expect(item('Back RCC wall')).toMatchObject({ unit: 'SFT', defaultRate: '250.00' });
    expect(item('Cement').defaultRate).toBeNull();
    expect(setup.aiAvailable).toBe(false);
    const again = (await client(app, hs.token).get('/quotation-setup')).body as QuoteSetup;
    expect(again.items.length).toBe(setup.items.length);
    expect(again.clauses.length).toBe(setup.clauses.length);
  });

  it('builds the three templates from one base and varies only the differing lines', async () => {
    const g = await compose({ templateId: grey().id });
    const r = await compose({ templateId: red().id });
    const f = await compose({ templateId: finishes().id });
    expect(g.sections.map((s) => s.heading)).toEqual([
      'CONTRACT VALUE',
      'a) WORK NOT INCLUDED',
      'b) ITEMS EXCLUDED FROM THE QUOTATION AND CHARGED EXTRA',
      'I. SUB STRUCTURE',
      'II. SUPER STRUCTURE (RED STRUCTURE)',
      'III. SCOPE OF WORK FOR GREY STRUCTURE',
      'CLIENT RESPONSIBILITIES',
      'GENERAL TERMS & CONDITIONS',
      'COMPLETION TIME',
      'SCHEDULE OF PAYMENTS',
    ]);
    expect(section(g, 'a) WORK NOT INCLUDED')).toMatchObject({ level: 2 });
    expect(section(g, 'GENERAL TERMS & CONDITIONS')).toMatchObject({ level: 1, style: 'lettered' });
    // Red structure: plaster and PCC are not included, and there is no grey structure scope.
    expect(section(r, 'a) WORK NOT INCLUDED')!.body).toContain('plaster, PCC (kacha floor)');
    expect(section(g, 'a) WORK NOT INCLUDED')!.body).not.toContain('plaster');
    expect(section(r, 'III. SCOPE OF WORK FOR GREY STRUCTURE')).toBeUndefined();
    expect(section(g, 'COMPLETION TIME')!.body).toContain('120 days');
    expect(section(r, 'COMPLETION TIME')!.body).toContain('90 days');
    // Finishes: everything included; lines we could not take from the agreement are placeholders.
    expect(section(f, 'IV. SCOPE OF WORK FOR FINISHES')!.body).toContain('[Edit:');
    expect(f.warnings).toContain('Fill in the lines marked [Edit: …] before sending');
    expect(g.warnings).not.toContain('Fill in the lines marked [Edit: …] before sending');
    // Shared sections are word for word the same.
    for (const h of ['I. SUB STRUCTURE', 'II. SUPER STRUCTURE (RED STRUCTURE)', 'CLIENT RESPONSIBILITIES', 'GENERAL TERMS & CONDITIONS', 'SCHEDULE OF PAYMENTS']) {
      expect(section(r, h)).toEqual(section(g, h));
      expect(section(f, h)).toEqual(section(g, h));
    }
    expect(g.documentKind).toBe('agreement');
    expect(f.documentTitle).toContain('(WITH FINISHES)');
  });

  it('keeps each company’s setup separate', async () => {
    const own = (await client(app, mzs.token).get('/quotation-setup')).body as QuoteSetup;
    const hsIds = new Set(setup.items.map((i) => i.id));
    expect(own.items.some((i) => hsIds.has(i.id))).toBe(false);
    expect((await client(app, mzs.token).patch(`/quotation-setup/items/${item('Back RCC wall').id}`, { defaultRate: '1' })).status).toBe(404);
    // A template cannot point at another company's clause.
    const bad = await client(app, mzs.token).post('/quotation-setup/templates', { name: 'Borrowed', contractType: 'fixed', clauseIds: [setup.clauses[0]!.id] });
    expect(bad.status).toBe(400);
    // Row-level security: the app role sees no other company's rows even without a filter.
    const db = new pg.Client({ connectionString: APP_URL });
    await db.connect();
    try {
      await db.query('begin');
      await db.query(`select set_config('app.company_id', $1, true)`, [mzs.company.id]);
      const { rows } = await db.query('select count(*)::int as n from quote_item where company_id = $1', [hs.company.id]);
      expect(rows[0].n).toBe(0);
      await db.query('rollback');
    } finally {
      await db.end();
    }
  });

  it('composes a grey structure draft with floors to fill in', async () => {
    const d = await compose({ templateId: grey().id });
    expect(d).toMatchObject({ contractType: 'without_material', rate: '520.00', templateId: grey().id, documentKind: 'agreement' });
    expect(d.floors).toEqual([
      { description: 'Ground Floor', area: '' },
      { description: 'First Floor', area: '' },
      { description: 'Mumty', area: '' },
    ]);
    expect(d.services).toEqual([]);
    expect(d.warnings).toEqual(['Enter the area of each floor, or clear the floors to quote one covered area']);
    expect(d.validUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Clauses linked to a catalog item come with it.
    const ep = await compose({ templateId: grey().id, items: [{ itemId: item('Electrical and plumbing work (labour, lump sum)').id }] });
    expect(section(ep, 'ELECTRICAL AND PLUMBING WORK')!.body).toContain('40% when grey-stage work starts');
  });

  it('flags missing figures instead of inventing them', async () => {
    const res = await client(app, hs.token).post('/quotation-setup/compose', { items: [{ itemId: item('Side boundary wall').id }] });
    const d = res.body as QuotationDraft;
    expect(d.services[0]).toMatchObject({ description: 'Side boundary wall', rate: null, qty: null, unit: 'RFT' });
    expect(d.warnings).toEqual(expect.arrayContaining(['Side boundary wall: enter the quantity', 'Side boundary wall: enter the rate']));
  });

  const AMOUNTS = ['150000', '100000', '200000', '150000', '200000', '75000'];
  const agreementBody = async () => {
    const { warnings: _w, ...draft } = await compose({ templateId: red().id });
    return {
      ...draft,
      customerId,
      location: 'House on Plot No. 1, Test Town',
      rate: '350',
      floors: [
        { description: 'Ground Floor', area: '1125' },
        { description: 'First Floor', area: '1125' },
        { description: 'Mumty', area: '250' },
      ],
      paymentSchedule: draft.paymentSchedule.map((m, i) => ({ milestone: m.milestone, amount: AMOUNTS[i], days: m.days })),
    };
  };

  it('saves an agreement by floor with a fixed-amount schedule and renders it in the agreement layout', async () => {
    const res = await client(app, hs.token).post('/quotations', await agreementBody());
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const q = res.body as Quotation;
    // Totals come from the domain code: (1,125 + 1,125 + 250) x 350.
    expect(q.coveredArea).toBe('2500.00');
    expect(q.baseValue).toBe('875000.00');
    expect(q.floors.map((f) => f.amount)).toEqual(['393750.00', '393750.00', '87500.00']);
    expect(q.paymentSchedule.map((m) => [m.amount, m.percent, m.days])).toEqual([
      ['150000.00', '17.14', 0],
      ['100000.00', '11.43', 15],
      ['200000.00', '22.86', 25],
      ['150000.00', '17.14', 20],
      ['200000.00', '22.86', 15],
      ['75000.00', '8.57', 15],
    ]);
    expect(q.customer).toMatchObject({ relation: 'S/o Mr. Parent', cnic: '00000-0000000-1' });

    await client(app, hs.token).patch('/company/profile', {
      bankDetails: 'Account Title: Test Account\nAccount No: 0000000000\nBank: Test Bank',
      signatoryName: 'Test Signatory',
      signatoryCnic: '00000-0000000-2',
    });
    const html = (await client(app, hs.token).get(`/quotations/${q.id}/document?format=html`)).text;
    expect(html).toContain('AGREEMENT FOR CONSTRUCTION OF HOUSE ON LABOUR RATE FOR RESIDENCE Mr. Client');
    expect(html).toContain('This agreement is being made on the');
    expect(html).toContain('possessing CNIC # 00000-0000000-1');
    expect(html).toContain('lump sum area of 2,500 sq. ft. at a labour rate of Rs. 350 per SFT for civil works up to red structure');
    expect(html).toContain('<td>Ground Floor</td><td class="num">1,125</td><td class="num">350</td><td class="num">393,750/-</td>');
    expect(html).toContain('875,000/-');
    expect(html).toContain('Rupees Eight Lakh Seventy-Five Thousand only');
    expect(html).toContain('against the estimated project cost of Rs. 875,000.');
    expect(html).toContain('To+40 days');
    expect(html).toContain('90 days');
    expect(html).toContain('<td>Account Title</td><td><strong>Test Account</strong></td>');
    expect(html).toContain('Witness-1');
    expect(html).toContain('Test Signatory');
    expect(html).toContain('<ol class="lettered"');
    expect(html).not.toContain('{{');
    // The value table is placed by the contract value section, not repeated.
    expect(html.match(/<th>FLOOR<\/th>/g)).toHaveLength(1);

    // A revision keeps the detail.
    await client(app, hs.token).post(`/quotations/${q.id}/send`);
    const rev = (await client(app, hs.token).post(`/quotations/${q.id}/revise`)).body as Quotation;
    expect(rev.sections).toEqual(q.sections);
    expect(rev.floors).toEqual(q.floors);
    expect(rev.paymentSchedule).toEqual(q.paymentSchedule);
    expect(rev.documentKind).toBe('agreement');

    const pdf = await client(app, hs.token).get(`/quotations/${rev.id}/document`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');

    // The project keeps the floor-wise value.
    await client(app, hs.token).post(`/quotations/${rev.id}/accept`);
    const p = await client(app, hs.token).post('/projects', { name: 'Plot 1 red structure', fromQuotationId: rev.id, siteAddress: 'Plot 1', paymentStages: [] });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
  });

  it('rejects milestone amounts that do not add up to the value', async () => {
    const body = await agreementBody();
    body.paymentSchedule[0]!.amount = '140000';
    const res = await client(app, hs.token).post('/quotations', body);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/add up to 865000.00 but the value is 875000.00/);
  });

  it('prints a short one-page quotation: cost, extra items and what the rate includes', async () => {
    const body = { ...(await agreementBody()), documentKind: 'quotation', documentTitle: null };
    const res = await client(app, hs.token).post('/quotations', body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const q = res.body as Quotation;
    expect(q.includedInRate).toContain('Plywood formwork');
    expect(q.extraItems).toContain('R.C.C wall | SFT | 250');
    const html = (await client(app, hs.token).get(`/quotations/${q.id}/document?format=html`)).text;
    expect(html).toContain('<h1>Quotation</h1>');
    expect(html).toContain('<td>Ground Floor</td><td class="num">1,125</td><td class="num">350</td><td class="num">393,750/-</td>');
    expect(html).toContain('Extra items (if required, charged separately)');
    expect(html).toContain('<td>Store room</td><td>Lump sum</td><td class="num">25,000/-</td>');
    expect(html).toContain('Included in the rate');
    // Red structure: plaster is not in the rate.
    expect(html).not.toContain('internal and external plaster');
    // No payment schedule, clauses, bank details or signatures on a quotation.
    for (const s of ['To+40 days', 'Witness-1', 'GENERAL TERMS', 'CLIENT RESPONSIBILITIES', 'This agreement is being made', 'Account Title']) expect(html).not.toContain(s);
  });

  it('prices finishing work by its item lines alone and turns it into a project', async () => {
    const d = await compose({ items: [{ itemId: item('Tile / marble flooring with skirting').id }, { itemId: item('Doors, windows and woodwork').id }] });
    const services = d.services.map((x) => (x.calcType === 'fixed' ? { ...x, amount: '150000' } : { ...x, qty: '1200', rate: '85' }));
    const { warnings: _w, ...draft } = d;
    const res = await client(app, hs.token).post('/quotations', {
      ...draft,
      services,
      customerId,
      location: 'House 7',
      paymentSchedule: [
        { milestone: 'Advance', percent: '30' },
        { milestone: 'Half way', percent: '40' },
        { milestone: 'Handover', percent: '30' },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const q = res.body as Quotation;
    expect(q.contractType).toBe('custom');
    expect(q.baseValue).toBe('0.00');
    expect(q.total).toBe('252000.00');
    expect(q.paymentSchedule.map((m) => m.amount)).toEqual(['75600.00', '100800.00', '75600.00']);
    const html = (await client(app, hs.token).get(`/quotations/${q.id}/document?format=html`)).text;
    expect(html).toContain('Description of work');
    expect(html).not.toContain('Schedule of payments');
    await client(app, hs.token).post(`/quotations/${q.id}/accept`);
    const p = await client(app, hs.token).post('/projects', { name: 'House 7 finishing', fromQuotationId: q.id, siteAddress: 'House 7', paymentStages: [] });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
  });

  it('moves a company on the first starter pack to the agreement templates without touching its own work', async () => {
    const admin = new pg.Client({ connectionString: (() => { const u = new URL(ADMIN_URL); u.pathname = `/${TEST_DB}`; return u.toString(); })() });
    await admin.connect();
    try {
      await admin.query(`insert into quote_template (company_id, name, contract_type) values ($1, 'Renovation', 'custom'), ($1, 'My own template', 'fixed')`, [mzs.company.id]);
      await admin.query('update company_profile set quote_starter_version = 1 where company_id = $1', [mzs.company.id]);
    } finally {
      await admin.end();
    }
    const before = (await client(app, mzs.token).get('/quotation-setup')).body as QuoteSetup;
    const byName = (n: string) => before.templates.find((x) => x.name === n);
    expect(byName('Renovation')!.status).toBe('archived');
    expect(byName('My own template')!.status).toBe('active');
    expect(byName('Grey structure (labour rate)')!.clauseIds.length).toBeGreaterThan(5);
    const after = (await client(app, mzs.token).get('/quotation-setup')).body as QuoteSetup;
    expect(after.clauses.length).toBe(before.clauses.length);
  });

  it('rejects a payment schedule that does not add up to 100%', async () => {
    const res = await client(app, hs.token).post('/quotations', {
      customerId,
      location: 'X',
      contractType: 'fixed',
      baseValue: '100000',
      paymentSchedule: [{ milestone: 'Advance', percent: '50' }],
    });
    expect(res.status).toBe(400);
  });

  it('lets the owner manage the catalog and templates', async () => {
    const clause = await client(app, hs.token).post('/quotation-setup/clauses', { section: 'Warranty', title: 'Seepage', body: 'Seepage repaired free for one year.' });
    expect(clause.status, JSON.stringify(clause.body)).toBe(201);
    const it1 = await client(app, hs.token).post('/quotation-setup/items', {
      name: 'Roof waterproofing (chemical)',
      unit: 'SFT',
      calcType: 'qty_rate',
      defaultRate: '45',
      details: 'Two coats of chemical waterproofing on the roof slab.',
      clauseIds: [clause.body.id],
    });
    expect(it1.status, JSON.stringify(it1.body)).toBe(201);
    expect(it1.body.clauseIds).toEqual([clause.body.id]);
    // A partial update keeps the linked clauses.
    const upd = await client(app, hs.token).patch(`/quotation-setup/items/${it1.body.id}`, { defaultRate: '50' });
    expect(upd.body).toMatchObject({ defaultRate: '50.00', clauseIds: [clause.body.id] });
    expect((await client(app, hs.token).post('/quotation-setup/items', { name: 'Roof waterproofing (chemical)' })).status).toBe(409);

    const tpl = await client(app, hs.token).post('/quotation-setup/templates', {
      name: 'Roof repair',
      contractType: 'custom',
      items: [{ itemId: it1.body.id, qty: '1000' }],
      paymentSchedule: [{ milestone: 'Advance', percent: '50' }, { milestone: 'Completion', percent: '50' }],
    });
    expect(tpl.status, JSON.stringify(tpl.body)).toBe(201);
    const d = (await client(app, hs.token).post('/quotation-setup/compose', { templateId: tpl.body.id })).body as QuotationDraft;
    expect(d.services[0]).toMatchObject({ qty: '1000.000', rate: '50.00' });
    expect(d.sections).toEqual([{ heading: 'Warranty', body: 'Seepage repaired free for one year.', level: 1, style: 'paragraph' }]);

    const archived = await client(app, hs.token).patch(`/quotation-setup/templates/${tpl.body.id}`, { status: 'archived' });
    expect(archived.body).toMatchObject({ status: 'archived', items: [{ itemId: it1.body.id, qty: '1000.000' }] });
  });

  it('needs the quotation.setup permission to change the setup', async () => {
    const role = await client(app, hs.token).post('/roles', { name: 'Sales clerk', grants: [{ key: 'quotation.create', projectScoped: false }] });
    expect(role.status, JSON.stringify(role.body)).toBe(201);
    await client(app, hs.token).post('/users', { name: 'Clerk', email: 'clerk@hs-qs.test', password: 'clerk-password-1', roleId: role.body.id });
    const clerk = (await login(app, 'clerk@hs-qs.test', 'clerk-password-1')).accessToken;
    expect((await client(app, clerk).get('/quotation-setup')).status).toBe(200);
    expect((await client(app, clerk).post('/quotation-setup/compose', { templateId: grey().id })).status).toBe(200);
    expect((await client(app, clerk).post('/quotation-setup/clauses', { section: 'X', title: 'Y', body: 'Z' })).status).toBe(403);
  });
});

describe('AI quotation assistant', () => {
  const fake = (choice: Partial<AiChoice>) => ({
    calls: [] as string[],
    async choose(_system: string, user: string) {
      this.calls.push(user);
      return { templateId: null, contractType: null, coveredArea: null, rate: null, items: [], clauseIds: [], summary: 'ok', unclear: [], ...choice };
    },
  });

  it('is off unless the server has a key and the company switches it on', async () => {
    const ai = app.get(QuoteAiService);
    ai.useClient(null);
    expect((await client(app, hs.token).post('/quotation-setup/ai-draft', { prompt: '10 marla grey structure labour only' })).status).toBe(503);
    ai.useClient(fake({}));
    expect((await client(app, hs.token).post('/quotation-setup/ai-draft', { prompt: '10 marla grey structure labour only' })).status).toBe(403);
    await client(app, hs.token).patch('/company/profile', { aiQuotationEnabled: true });
    expect(((await client(app, hs.token).get('/quotation-setup')).body as QuoteSetup).aiAvailable).toBe(true);
  });

  it('builds the draft from the company catalog and keeps only figures the user typed', async () => {
    const f = fake({
      templateId: grey().id,
      coveredArea: '5,089',
      rate: '600', // not in the description: must be dropped
      items: [
        { itemId: item('Back RCC wall').id, qty: '300' },
        { itemId: '00000000-0000-7000-8000-000000000000', qty: '1' }, // not in the catalog
      ],
      summary: 'Grey structure labour only with a back RCC wall.',
      unclear: ['solar panels'],
    });
    app.get(QuoteAiService).useClient(f);
    const res = await client(app, hs.token).post('/quotation-setup/ai-draft', {
      prompt: 'Mr. Client, 10 marla house, covered area 5,089 sft, grey structure labour only, back RCC wall 300 sft, solar panels',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const { draft, summary } = res.body as AiQuotationResult;
    expect(summary).toContain('back RCC wall');
    expect(draft).toMatchObject({ templateId: grey().id, coveredArea: '5089', rate: '520.00' });
    expect(draft.services.map((s) => s.description)).toEqual(['Back RCC wall']);
    expect(draft.services[0]).toMatchObject({ qty: '300', rate: '250.00' });
    expect(draft.warnings[0]).toMatch(/Drafted by AI/);
    expect(draft.warnings).toEqual(expect.arrayContaining(['Not matched: solar panels', 'Rate 600 was not in your description, so it was left empty', 'Some suggestions were not in your catalog and were left out']));
    // The request carries the catalog, not other companies' data.
    expect(f.calls[0]).toContain(grey().id);
    const mzsSetup = (await client(app, mzs.token).get('/quotation-setup')).body as QuoteSetup;
    expect(f.calls[0]).not.toContain(mzsSetup.items[0]!.id);
  });

  it('reports an unreachable AI service clearly', async () => {
    app.get(QuoteAiService).useClient({
      choose: async () => {
        throw new Error('network down');
      },
    });
    const res = await client(app, hs.token).post('/quotation-setup/ai-draft', { prompt: 'grey structure for 5 marla house' });
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/not reachable/);
    app.get(QuoteAiService).useClient(null);
  });
});
