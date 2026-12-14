/**
 * Detailed quotations: work-item catalog, terms and conditions library,
 * templates (starter pack from the Home Solutions grey structure agreement)
 * and the optional AI draft assistant.
 */
import type { INestApplication } from '@nestjs/common';
import type { AiQuotationResult, Quotation, QuotationDraft, QuoteSetup } from '@seds/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AiChoice, QuoteAiService } from '../src/sales/quote-ai.service';
import { APP_URL } from './env';
import { client, createCompany, createTestApp, login, loginPlatform } from './harness';

let app: INestApplication;
let hs: { company: { id: string; name: string }; token: string };
let mzs: { company: { id: string; name: string }; token: string };
let setup: QuoteSetup;
let customerId: string;

const grey = () => setup.templates.find((t) => t.name === 'Grey structure (labour only)')!;
const item = (name: string) => setup.items.find((i) => i.name === name)!;

beforeAll(async () => {
  app = await createTestApp();
  const platform = (await loginPlatform(app)).accessToken;
  hs = await createCompany(app, platform, { name: 'Home Solution QS', email: 'owner@hs-qs.test' });
  mzs = await createCompany(app, platform, { name: 'MZS QS', email: 'owner@mzs-qs.test' });
  customerId = (await client(app, hs.token).post('/customers', { name: 'Mr. Client', phone: '0300-1111111' })).body.id;
});

afterAll(async () => {
  await app?.close();
});

describe('quotation setup', () => {
  it('gives each company the starter catalog, clauses and templates once', async () => {
    const res = await client(app, hs.token).get('/quotation-setup');
    expect(res.status).toBe(200);
    setup = res.body;
    expect(setup.templates.map((t) => t.name).sort()).toEqual(['Finishing work', 'Grey structure (labour only)', 'Grey structure (with material)', 'Renovation']);
    expect(grey().defaultRate).toBe('520.00');
    expect(grey().paymentSchedule.map((m) => m.percent)).toEqual(['15', '10', '15', '10', '15', '10', '15', '10']);
    expect(item('Back RCC wall')).toMatchObject({ unit: 'SFT', defaultRate: '250.00' });
    // Rates the agreement does not state are left empty, never guessed.
    expect(item('Cement').defaultRate).toBeNull();
    expect(setup.aiAvailable).toBe(false);
    const again = (await client(app, hs.token).get('/quotation-setup')).body as QuoteSetup;
    expect(again.items.length).toBe(setup.items.length);
    expect(again.clauses.length).toBe(setup.clauses.length);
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

  it('composes a detailed grey structure draft from the template', async () => {
    const res = await client(app, hs.token).post('/quotation-setup/compose', { templateId: grey().id, coveredArea: '5089' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const d = res.body as QuotationDraft;
    expect(d).toMatchObject({ contractType: 'without_material', coveredArea: '5089', rate: '520.00', templateId: grey().id });
    expect(d.baseDescription).toContain('grey structure');
    expect(d.services).toEqual([
      expect.objectContaining({ description: 'Electrical and plumbing work (labour, lump sum)', calcType: 'fixed', amount: '400000.00', unit: 'Lump sum' }),
    ]);
    const headings = d.sections.map((s) => s.heading);
    expect(headings[0]).toBe('Contract value');
    expect(headings).toEqual(expect.arrayContaining(['Scope of work: substructure', 'Exclusions and extra-rate items', 'Payment terms', 'Termination', 'Electrical and plumbing work']));
    // Clauses linked to the electrical and plumbing item come with it.
    expect(d.sections.find((s) => s.heading === 'Electrical and plumbing work')!.body).toContain('40% when grey-stage work starts');
    expect(d.validUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(d.warnings).toEqual([]);
  });

  it('flags missing figures instead of inventing them', async () => {
    const res = await client(app, hs.token).post('/quotation-setup/compose', { items: [{ itemId: item('Side boundary wall').id }] });
    const d = res.body as QuotationDraft;
    expect(d.services[0]).toMatchObject({ description: 'Side boundary wall', rate: null, qty: null, unit: 'RFT' });
    expect(d.warnings).toEqual(expect.arrayContaining(['Side boundary wall: enter the quantity', 'Side boundary wall: enter the rate']));
  });

  it('saves the agreement example and renders a detailed document', async () => {
    const d = (await client(app, hs.token).post('/quotation-setup/compose', { templateId: grey().id, coveredArea: '5089' })).body as QuotationDraft;
    const { warnings: _w, ...draft } = d;
    const res = await client(app, hs.token).post('/quotations', { ...draft, customerId, location: 'Plot No. 12 and 13, Islamabad' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const q = res.body as Quotation;
    // Totals come from the domain code: 5,089 x 520 + 400,000.
    expect(q.baseValue).toBe('2646280.00');
    expect(q.total).toBe('3046280.00');
    expect(q.paymentSchedule.map((m) => m.amount)).toEqual(['396942.00', '264628.00', '396942.00', '264628.00', '396942.00', '264628.00', '396942.00', '264628.00']);
    expect(q.lines[0]).toMatchObject({ unit: 'Lump sum' });
    expect(q.sections.length).toBeGreaterThan(8);

    const html = (await client(app, hs.token).get(`/quotations/${q.id}/document?format=html`)).text;
    expect(html).toContain('Bill of quantities');
    expect(html).toContain('Rupees Thirty Lakh Forty-Six Thousand Two Hundred and Eighty only');
    expect(html).toContain('Payment schedule');
    expect(html).toContain('396,942');
    // Placeholders are filled from the quotation's own figures.
    expect(html).toContain('The agreed labour rate is Rs. 520 per square foot');
    expect(html).toContain('If it differs from 5,089 sq. ft.');
    expect(html).not.toContain('{{');
    expect(html).toContain('Brick masonry up to plinth level');

    // A revision keeps the detail.
    await client(app, hs.token).post(`/quotations/${q.id}/send`);
    const rev = (await client(app, hs.token).post(`/quotations/${q.id}/revise`)).body as Quotation;
    expect(rev.sections).toEqual(q.sections);
    expect(rev.lines[0]!.details).toBe(q.lines[0]!.details);
    expect(rev.paymentSchedule).toEqual(q.paymentSchedule);

    const pdf = await client(app, hs.token).get(`/quotations/${q.id}/document`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
  });

  it('prices finishing work by its item lines alone and turns it into a project', async () => {
    const fin = setup.templates.find((t) => t.name === 'Finishing work')!;
    const d = (await client(app, hs.token).post('/quotation-setup/compose', { templateId: fin.id })).body as QuotationDraft;
    const services = d.services.map((s) => (s.calcType === 'fixed' ? { ...s, amount: '150000' } : { ...s, qty: '1200', rate: '85' }));
    const { warnings: _w, ...draft } = d;
    const res = await client(app, hs.token).post('/quotations', { ...draft, services, customerId, location: 'House 7' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const q = res.body as Quotation;
    expect(q.baseValue).toBe('0.00');
    expect(q.total).toBe('456000.00');
    expect(q.paymentSchedule.map((m) => m.amount)).toEqual(['136800.00', '182400.00', '136800.00']);
    await client(app, hs.token).post(`/quotations/${q.id}/accept`);
    const p = await client(app, hs.token).post('/projects', { name: 'House 7 finishing', fromQuotationId: q.id, siteAddress: 'House 7', paymentStages: [] });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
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
    expect(d.sections).toEqual([{ heading: 'Warranty', body: 'Seepage repaired free for one year.' }]);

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
    expect(draft.services.map((s) => s.description)).toEqual(['Electrical and plumbing work (labour, lump sum)', 'Back RCC wall']);
    expect(draft.services[1]).toMatchObject({ qty: '300', rate: '250.00' });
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
