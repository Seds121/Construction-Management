/**
 * Phase 2 gate: customers, quotations, contracts, projects and client receipts.
 * Each block maps to an "Owner review / developer test" in the requirements (sections 03 to 06).
 */
import type { INestApplication } from '@nestjs/common';
import type { CustomerStatement, ProjectDetail, Quotation, Receipt } from '@seds/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_URL } from './env';
import { addEmployee, client, createCompany, createTestApp, login, loginPlatform, newKey } from './harness';

let app: INestApplication;
let platform: string;
let hs: { company: { id: string; name: string }; token: string };
let mzs: { company: { id: string; name: string }; token: string };

// A tiny valid PNG (1x1 pixel) used as a logo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const LABOUR_QUOTE = {
  location: 'Plot # 50, DHA Phase 6',
  contractType: 'without_material',
  coveredArea: '2000',
  rate: '600',
  services: [
    { description: 'Electrical work', calcType: 'fixed', amount: '100000' },
    { description: 'Plumbing work', calcType: 'fixed', amount: '100000' },
  ],
};

const STAGES_5M = [
  { name: 'Advance', percent: '10' },
  { name: 'Excavation / foundation', percent: '15' },
  { name: 'Ground-floor roof', percent: '20' },
  { name: 'First-floor roof', percent: '20' },
  { name: 'Brickwork', percent: '15' },
  { name: 'Plaster', percent: '15' },
  { name: 'Final handover', percent: '5' },
];

async function newCustomer(token: string, name = 'Mr. ABC', phone = '0321-7654321') {
  const res = await client(app, token).post('/customers', { name, phone, address: 'House 1, Street 2, Lahore' });
  expect(res.status).toBe(201);
  return res.body as { id: string; code: string; name: string };
}

async function newProject(token: string, customerId: string, name: string, contract: object, paymentStages: object[] = []) {
  const res = await client(app, token).post('/projects', { name, customerId, siteAddress: name, startDate: '2026-12-01', contract, paymentStages });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as ProjectDetail;
}

async function receive(token: string, body: object, key = newKey()) {
  return client(app, token).post('/receipts', { method: 'cash', ...body }, key);
}

beforeAll(async () => {
  app = await createTestApp();
  platform = (await loginPlatform(app)).accessToken;
  hs = await createCompany(app, platform, { name: 'Home Solution P2', email: 'owner@hs-p2.test' });
  mzs = await createCompany(app, platform, { name: 'MZS P2', email: 'owner@mzs-p2.test', modules: ['projects', 'sales', 'teams'] });
  // Branding: Home Solution has a logo, MZS does not.
  const r = await client(app, platform).post(`/platform/companies/${hs.company.id}/logo`).attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' });
  expect(r.status).toBe(200);
  await client(app, hs.token).patch('/company/profile', { quotationTerms: 'Prices valid for 30 days. Materials by customer.' });
});

afterAll(async () => {
  await app?.close();
});

describe('03 Customers and quotations', () => {
  let hsQuote: Quotation;

  it('generates a Home Solution quotation of Rs. 1,400,000 and the same example for MZS, each with its own numbering', async () => {
    const hsCust = await newCustomer(hs.token);
    const mzsCust = await newCustomer(mzs.token);
    expect(hsCust.code).toBe('CUS-001');
    expect(mzsCust.code).toBe('CUS-001');

    const a = await client(app, hs.token).post('/quotations', { ...LABOUR_QUOTE, customerId: hsCust.id });
    const b = await client(app, mzs.token).post('/quotations', { ...LABOUR_QUOTE, customerId: mzsCust.id });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    hsQuote = a.body;
    expect(hsQuote.number).toBe('QUO-0001');
    expect(b.body.number).toBe('QUO-0001');
    for (const q of [a.body, b.body] as Quotation[]) {
      expect(q.baseValue).toBe('1200000.00');
      expect(q.extrasValue).toBe('200000.00');
      expect(q.total).toBe('1400000.00');
      expect(q.status).toBe('draft');
    }
    // Company standard terms are used when none are typed.
    expect(hsQuote.terms).toMatch(/30 days/);
    expect(b.body.terms).toBeNull();
  });

  it('each quotation document carries only its own company branding', async () => {
    const html = await client(app, hs.token).get(`/quotations/${hsQuote.id}/document?format=html`);
    expect(html.status).toBe(200);
    expect(html.text).toContain('Home Solution P2');
    expect(html.text).not.toContain('MZS');
    expect(html.text).toContain('data:image/png;base64,');
    expect(html.text).toContain('Rs. 1,400,000');
    expect(html.text).toContain('2,000 sq. ft. x Rs. 600');
    const mzsList = (await client(app, mzs.token).get('/quotations')).body.items as Quotation[];
    const mzsHtml = await client(app, mzs.token).get(`/quotations/${mzsList[0]!.id}/document?format=html`);
    expect(mzsHtml.text).toContain('MZS P2');
    expect(mzsHtml.text).not.toContain('Home Solution');
    expect(mzsHtml.text).not.toContain('data:image');
  });

  it('renders the quotation as a PDF', async () => {
    const res = await client(app, hs.token).get(`/quotations/${hsQuote.id}/document`).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect((res.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('the customer has no login', async () => {
    const res = await client(app).post('/auth/login', { identifier: '0321-7654321', password: 'anything-at-all' });
    expect(res.status).toBe(401);
  });

  it('a revised quotation keeps its earlier version', async () => {
    const sent = await client(app, hs.token).post(`/quotations/${hsQuote.id}/send`);
    expect(sent.body.status).toBe('sent');
    expect((await client(app, hs.token).patch(`/quotations/${hsQuote.id}`, { ...LABOUR_QUOTE, customerId: hsQuote.customer.id })).status).toBe(409);
    const rev = await client(app, hs.token).post(`/quotations/${hsQuote.id}/revise`);
    expect(rev.status).toBe(201);
    expect(rev.body.number).toBe('QUO-0001');
    expect(rev.body.version).toBe(2);
    // The revision drops plumbing (already included in the base rate) and must not double count it.
    const edited = await client(app, hs.token).patch(`/quotations/${rev.body.id}`, {
      ...LABOUR_QUOTE,
      customerId: hsQuote.customer.id,
      services: [LABOUR_QUOTE.services[0]],
    });
    expect(edited.body.total).toBe('1300000.00');
    const old = (await client(app, hs.token).get(`/quotations/${hsQuote.id}`)).body as Quotation;
    expect(old.status).toBe('superseded');
    expect(old.total).toBe('1400000.00');
    expect(edited.body.versions.map((v: { version: number; status: string }) => [v.version, v.status])).toEqual([
      [1, 'superseded'],
      [2, 'draft'],
    ]);
    hsQuote = edited.body;
  });
});

describe('04 Contracts and project setup', () => {
  it('a 2,000 sq. ft. labour contract at Rs. 600 plus Rs. 200,000 extras totals Rs. 1,400,000', async () => {
    const cust = await newCustomer(hs.token, 'Contract Customer', '0333-1000001');
    const p = await newProject(hs.token, cust.id, 'Plot # 51', {
      contractType: 'without_material',
      coveredArea: '2000',
      rate: '600',
      services: [{ description: 'Separate services', calcType: 'fixed', amount: '200000' }],
    });
    expect(p.code).toMatch(/^PRJ-\d{3}$/);
    expect(p.contract!.baseValue).toBe('1200000.00');
    expect(p.contract!.originalValue).toBe('1400000.00');
    expect(p.contractValue).toBe('1400000.00');
  });

  it('floor-wise area and the with-material example (Rs. 5,000,000)', async () => {
    const cust = await newCustomer(hs.token, 'Floors Customer', '0333-1000002');
    const p = await newProject(hs.token, cust.id, 'Plot # 52', {
      contractType: 'with_material',
      rate: '2500',
      floors: [
        { description: 'Ground floor', area: '1100' },
        { description: 'First floor', area: '900' },
      ],
    });
    expect(p.contract!.coveredArea).toBe('2000.00');
    expect(p.contract!.originalValue).toBe('5000000.00');
    expect(p.contract!.floors.map((f) => f.amount)).toEqual(['2750000.00', '2250000.00']);
  });

  it('an accepted quotation links to exactly one project', async () => {
    const q = (await client(app, hs.token).get('/quotations')).body.items[0] as Quotation;
    // Not accepted yet: refused.
    expect((await client(app, hs.token).post('/projects', { name: 'Plot # 50', fromQuotationId: q.id })).status).toBe(409);
    expect((await client(app, hs.token).post(`/quotations/${q.id}/accept`)).body.status).toBe('accepted');
    const created = await client(app, hs.token).post('/projects', { name: 'Plot # 50', fromQuotationId: q.id, paymentStages: [{ name: 'Advance', amount: '300000' }] });
    expect(created.status).toBe(201);
    expect(created.body.contract.quotationId).toBe(q.id);
    expect(created.body.contract.originalValue).toBe(q.total);
    expect(created.body.customer.id).toBe(q.customer.id);
    const again = await client(app, hs.token).post('/projects', { name: 'Plot # 50 copy', fromQuotationId: q.id });
    expect(again.status).toBe(409);
    expect((await client(app, hs.token).get(`/quotations/${q.id}`)).body.projectId).toBe(created.body.id);
    expect((await client(app, hs.token).post(`/quotations/${q.id}/revise`)).status).toBe(409);
  });

  it('variations keep the original value and revise the contract value', async () => {
    const cust = await newCustomer(hs.token, 'Variation Customer', '0333-1000003');
    const p = await newProject(hs.token, cust.id, 'Plot # 53', { contractType: 'fixed', baseValue: '1000000' });
    const add = await client(app, hs.token).post(`/contracts/${p.contract!.id}/variations`, { date: '2026-12-10', description: 'Extra boundary wall', kind: 'addition', amount: '150000' });
    expect(add.status).toBe(201);
    const red = await client(app, hs.token).post(`/contracts/${p.contract!.id}/variations`, { date: '2026-12-11', description: 'Remove porch', kind: 'reduction', amount: '50000' });
    expect(red.body.contract.originalValue).toBe('1000000.00');
    expect(red.body.contract.revisedValue).toBe('1100000.00');
    expect(red.body.contract.variations).toHaveLength(2);
    const tooMuch = await client(app, hs.token).post(`/contracts/${p.contract!.id}/variations`, { date: '2026-12-11', description: 'x', kind: 'reduction', amount: '1100000' });
    expect(tooMuch.status).toBe(400);
  });
});

describe('05A Client payments', () => {
  let project5m: ProjectDetail;

  beforeAll(async () => {
    const cust = await newCustomer(hs.token, 'Five Million Customer', '0333-1000004');
    project5m = await newProject(hs.token, cust.id, 'Plot # 60', { contractType: 'with_material', coveredArea: '2000', rate: '2500' }, STAGES_5M);
  });

  it('builds the sample schedule from percentages', () => {
    expect(project5m.contract!.stages.map((s) => s.amount)).toEqual([
      '500000.00', '750000.00', '1000000.00', '1000000.00', '750000.00', '750000.00', '250000.00',
    ]);
    expect(project5m.contract!.summary.unscheduled).toBe('0.00');
  });

  it('receiving Rs. 1,250,000 leaves a remaining contract balance of Rs. 3,750,000; a duplicate does not post twice', async () => {
    const [advance, excavation] = project5m.contract!.stages;
    const key = newKey();
    const first = await receive(hs.token, { projectId: project5m.id, date: '2026-12-01', amount: '500000', reference: 'ADV', allocations: [{ paymentStageId: advance!.id, amount: '500000' }] }, key);
    expect(first.status).toBe(201);
    const r1 = first.body as Receipt;
    expect(r1.number).toMatch(/^RCP-\d{4}$/);
    // Double click / mobile retry with the same key.
    const dup = await receive(hs.token, { projectId: project5m.id, date: '2026-12-01', amount: '500000', allocations: [{ paymentStageId: advance!.id, amount: '500000' }] }, key);
    expect(dup.status).toBe(200);
    expect(dup.body.id).toBe(r1.id);
    // Two partial receipts against one stage, sent at the same time with different keys, plus concurrent duplicates.
    const k2 = newKey();
    const results = await Promise.all([
      receive(hs.token, { projectId: project5m.id, date: '2026-12-05', amount: '400000', method: 'transfer', reference: 'TRX-1', allocations: [{ paymentStageId: excavation!.id, amount: '400000' }] }, k2),
      receive(hs.token, { projectId: project5m.id, date: '2026-12-05', amount: '400000', method: 'transfer', reference: 'TRX-1', allocations: [{ paymentStageId: excavation!.id, amount: '400000' }] }, k2),
      receive(hs.token, { projectId: project5m.id, date: '2026-12-06', amount: '350000', method: 'cheque', reference: 'CHQ-9', allocations: [{ paymentStageId: excavation!.id, amount: '350000' }] }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201, 201]);
    expect(results[0]!.body.id).toBe(results[1]!.body.id);

    const p = (await client(app, hs.token).get(`/projects/${project5m.id}`)).body as ProjectDetail;
    expect(p.contract!.summary.received).toBe('1250000.00');
    expect(p.contract!.summary.remainingBalance).toBe('3750000.00');
    expect(p.contract!.stages.slice(0, 3).map((s) => s.received)).toEqual(['500000.00', '750000.00', '0.00']);
    // The ledger agrees: customer deposits hold exactly Rs. 1,250,000 for this project; no revenue is recognised.
    expect(p.financials!.clientReceipts).toBe('1250000.00');
    expect(p.financials!.remainingBalance).toBe('3750000.00');
    expect(p.financials!.netCashFlow).toBe('1250000.00');
    const list = await client(app, hs.token).get(`/receipts?projectId=${project5m.id}`);
    expect(list.body.total).toBe(3);
  });

  it('amount due is the unpaid part of stages marked due; a future instalment is not overdue', async () => {
    let p = (await client(app, hs.token).get(`/projects/${project5m.id}`)).body as ProjectDetail;
    expect(p.contract!.summary.amountDue).toBe('0.00');
    const groundRoof = p.contract!.stages[2]!;
    // Moving the construction stage does not make anything due.
    const stages = (await client(app, hs.token).get('/stages')).body as { id: string; name: string }[];
    await client(app, hs.token).post(`/projects/${project5m.id}/stage`, { stageId: stages.find((s) => s.name === 'Ground-floor roof')!.id, date: '2026-12-12' });
    p = (await client(app, hs.token).get(`/projects/${project5m.id}`)).body;
    expect(p.contract!.summary.amountDue).toBe('0.00');
    const marked = await client(app, hs.token).post(`/payment-stages/${groundRoof.id}/mark-due`, {});
    expect(marked.status).toBe(200);
    expect(marked.body.contract.summary.amountDue).toBe('1000000.00');
  });

  it('records an unallocated advance and applies it to a stage later, within what the stage needs', async () => {
    const cust = await newCustomer(hs.token, 'Advance Customer', '0333-1000005');
    const p = await newProject(hs.token, cust.id, 'Plot # 61', { contractType: 'fixed', baseValue: '1000000' }, [
      { name: 'Advance', amount: '200000' },
      { name: 'Completion', amount: '800000' },
    ]);
    const r = (await receive(hs.token, { projectId: p.id, date: '2026-12-02', amount: '300000' })).body as Receipt;
    expect(r.unallocated).toBe('300000.00');
    const over = await client(app, hs.token).post(`/receipts/${r.id}/allocate`, { allocations: [{ paymentStageId: p.contract!.stages[0]!.id, amount: '250000' }] });
    expect(over.status).toBe(400);
    const ok = await client(app, hs.token).post(`/receipts/${r.id}/allocate`, {
      allocations: [
        { paymentStageId: p.contract!.stages[0]!.id, amount: '200000' },
        { paymentStageId: p.contract!.stages[1]!.id, amount: '100000' },
      ],
    });
    expect(ok.status).toBe(201);
    expect(ok.body.unallocated).toBe('0.00');
    // The schedule cannot drop below what was already received on a stage, nor remove a paid stage.
    const shrink = await client(app, hs.token).put(`/contracts/${p.contract!.id}/payment-stages`, {
      stages: [{ id: p.contract!.stages[0]!.id, name: 'Advance', amount: '100000' }, { id: p.contract!.stages[1]!.id, name: 'Completion', amount: '900000' }],
    });
    expect(shrink.status).toBe(409);
    const drop = await client(app, hs.token).put(`/contracts/${p.contract!.id}/payment-stages`, { stages: [{ id: p.contract!.stages[1]!.id, name: 'Completion', amount: '1000000' }] });
    expect(drop.status).toBe(409);
  });

  it('a reversed receipt stays visible, leaves the balance as before and cannot be reversed twice', async () => {
    const cust = await newCustomer(hs.token, 'Reversal Customer', '0333-1000006');
    const p = await newProject(hs.token, cust.id, 'Plot # 62', { contractType: 'fixed', baseValue: '500000' });
    const r = (await receive(hs.token, { projectId: p.id, date: '2026-12-03', amount: '120000' })).body as Receipt;
    const rev = await client(app, hs.token).post(`/receipts/${r.id}/reverse`, { reason: 'Entered against the wrong project' }, newKey());
    expect(rev.status).toBe(201);
    expect(rev.body.status).toBe('reversed');
    expect(rev.body.reversalEntryId).toBeTruthy();
    const again = await client(app, hs.token).post(`/receipts/${r.id}/reverse`, { reason: 'again' }, newKey());
    expect(again.status).toBe(409);
    const after = (await client(app, hs.token).get(`/projects/${p.id}`)).body as ProjectDetail;
    expect(after.contract!.summary.received).toBe('0.00');
    expect(after.financials!.clientReceipts).toBe('0.00');
    expect((await client(app, hs.token).get(`/receipts?projectId=${p.id}`)).body.items[0].status).toBe('reversed');
    // Reversing through the general ledger route updates the receipt the same way.
    const r2 = (await receive(hs.token, { projectId: p.id, date: '2026-12-04', amount: '80000' })).body as Receipt;
    expect((await client(app, hs.token).post(`/entries/${r2.journalEntryId}/reverse`, { reason: 'Bounced cheque' }, newKey())).status).toBe(201);
    expect((await client(app, hs.token).get(`/receipts/${r2.id}`)).body.status).toBe('reversed');
  });

  it('the receipt document is branded and renders', async () => {
    const list = await client(app, hs.token).get(`/receipts?projectId=${project5m.id}`);
    const html = await client(app, hs.token).get(`/receipts/${list.body.items[0].id}/document?format=html`);
    expect(html.status).toBe(200);
    expect(html.text).toContain('Payment receipt');
    expect(html.text).toContain('Home Solution P2');
  });
});

describe('05B Customer payment statement', () => {
  let customerId: string;
  let projectId: string;

  beforeAll(async () => {
    const cust = await newCustomer(hs.token, 'Statement Customer', '0333-1000007');
    customerId = cust.id;
    const p = await newProject(hs.token, cust.id, 'Plot # 70', {
      contractType: 'without_material',
      coveredArea: '2000',
      rate: '600',
      services: [{ description: 'Electrical and plumbing', calcType: 'fixed', amount: '200000' }],
    }, [
      { name: 'Advance', amount: '300000' },
      { name: 'Foundation', amount: '200000' },
      { name: 'Ground-floor structure', amount: '250000' },
      { name: 'Remaining works', amount: '650000' },
    ]);
    projectId = p.id;
    const s = p.contract!.stages;
    await receive(hs.token, { projectId, date: '2026-12-01', amount: '300000', allocations: [{ paymentStageId: s[0]!.id, amount: '300000' }] });
    await receive(hs.token, { projectId, date: '2026-12-05', amount: '200000', allocations: [{ paymentStageId: s[1]!.id, amount: '200000' }] });
    await receive(hs.token, { projectId, date: '2026-12-10', amount: '250000', allocations: [{ paymentStageId: s[2]!.id, amount: '250000' }] });
  });

  it('Rs. 750,000 received plus Rs. 650,000 remaining equals Rs. 1,400,000', async () => {
    const res = await client(app, hs.token).get(`/customers/${customerId}/statement`);
    expect(res.status).toBe(200);
    const s = res.body as CustomerStatement;
    expect(s.contract.contractValue).toBe('1400000.00');
    expect(s.payments.map((p) => [p.date, p.description, p.amount])).toEqual([
      ['2026-12-01', 'Advance', '300000.00'],
      ['2026-12-05', 'Foundation', '200000.00'],
      ['2026-12-10', 'Ground-floor structure', '250000.00'],
    ]);
    expect(s.totalReceived).toBe('750000.00');
    expect(s.remainingBalance).toBe('650000.00');
  });

  it('the statement contains no internal cost data', async () => {
    const json = (await client(app, hs.token).get(`/customers/${customerId}/statement`)).text;
    const html = (await client(app, hs.token).get(`/customers/${customerId}/statement/document?format=html&projectId=${projectId}`)).text;
    // Signed file links and embedded images are random base64; check the words a person would read.
    const strip = (t: string) => t.replace(/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+/g, '').replace(/\/api\/v1\/files\/[\w.-]+/g, '').replace(/<style>[\s\S]*?<\/style>/, '');
    for (const doc of [strip(json), strip(html)]) {
      expect(doc).not.toMatch(/cost|supplier|team|salar|profit|margin|payable|"balance"|accountBalance/i);
    }
    expect(html).toContain('Rs. 750,000');
    expect(html).toContain('Rs. 650,000');
    expect(Object.keys(JSON.parse(json)).sort()).toEqual(['company', 'contract', 'customer', 'payments', 'project', 'remainingBalance', 'statementDate', 'totalReceived']);
  });
});

describe('06 Project management', () => {
  it('updating a stage does not change financial balances', async () => {
    const cust = await newCustomer(hs.token, 'Stage Customer', '0333-1000008');
    const p = await newProject(hs.token, cust.id, 'Plot # 80', { contractType: 'fixed', baseValue: '1400000' }, [{ name: 'Advance', amount: '400000' }]);
    await receive(hs.token, { projectId: p.id, date: '2026-12-01', amount: '800000' });
    const before = (await client(app, hs.token).get(`/projects/${p.id}`)).body as ProjectDetail;
    const stages = (await client(app, hs.token).get('/stages')).body as { id: string; name: string }[];
    const res = await client(app, hs.token).post(`/projects/${p.id}/stage`, { stageId: stages.find((s) => s.name === 'Foundation')!.id, date: '2026-12-08', note: 'Footings poured' });
    expect(res.status).toBe(200);
    const after = res.body as ProjectDetail;
    expect(after.currentStage).toBe('Foundation');
    expect(after.stageLog[0]!.note).toBe('Footings poured');
    expect(after.financials).toEqual(before.financials);
    expect(after.contract!.summary).toEqual(before.contract!.summary);
    // Illustrative overview from the requirements: Rs. 1,400,000 contract, Rs. 800,000 received, Rs. 600,000 remaining.
    expect(after.financials!.contractValue).toBe('1400000.00');
    expect(after.financials!.clientReceipts).toBe('800000.00');
    expect(after.financials!.remainingBalance).toBe('600000.00');
  });

  it('recent projects are the five most recently updated', async () => {
    const all = (await client(app, hs.token).get('/projects?limit=100')).body.items as { id: string; name: string }[];
    expect(all.length).toBeGreaterThan(5);
    const oldest = all[all.length - 1]!;
    const stages = (await client(app, hs.token).get('/stages')).body as { id: string }[];
    await client(app, hs.token).post(`/projects/${oldest.id}/stage`, { stageId: stages[0]!.id, date: '2026-12-13' });
    const recent = (await client(app, hs.token).get('/projects?recent=5')).body.items as { id: string }[];
    expect(recent).toHaveLength(5);
    expect(recent[0]!.id).toBe(oldest.id);
  });

  it('shows the optional budget against actual costs', async () => {
    const cust = await newCustomer(hs.token, 'Budget Customer', '0333-1000009');
    const p = await newProject(hs.token, cust.id, 'Plot # 81', { contractType: 'fixed', baseValue: '900000' });
    const res = await client(app, hs.token).put(`/projects/${p.id}/budget`, { lines: [{ category: 'material', amount: '400000' }, { category: 'team', amount: '200000' }] });
    expect(res.body.financials.budget).toEqual([
      { category: 'material', amount: '400000.00', actual: '0.00' },
      { category: 'team', amount: '200000.00', actual: '0.00' },
    ]);
  });
});

describe('Roles, project scope and tenant isolation', () => {
  let siteManager: { id: string; token: string };
  let dataEntry: { id: string; token: string };
  let assigned: ProjectDetail;
  let other: ProjectDetail;

  beforeAll(async () => {
    const cust = await newCustomer(hs.token, 'Scope Customer', '0333-1000010');
    assigned = await newProject(hs.token, cust.id, 'Plot # 90', { contractType: 'fixed', baseValue: '600000' });
    other = await newProject(hs.token, cust.id, 'Plot # 91', { contractType: 'fixed', baseValue: '700000' });
    siteManager = await addEmployee(app, hs.token, 'site_manager', 'sm@hs-p2.test');
    dataEntry = await addEmployee(app, hs.token, 'data_entry', 'de@hs-p2.test');
    const res = await client(app, hs.token).put(`/users/${siteManager.id}/projects`, { projectIds: [assigned.id] });
    expect(res.status).toBe(200);
  });

  it('a site manager sees and records receipts only on assigned projects', async () => {
    const c = client(app, siteManager.token);
    const list = (await c.get('/projects')).body.items as { id: string }[];
    expect(list.map((p) => p.id)).toEqual([assigned.id]);
    expect((await c.get(`/projects/${other.id}`)).status).toBe(404);
    const mine = (await c.get(`/projects/${assigned.id}`)).body as ProjectDetail;
    expect(mine.financials).not.toBeNull();
    expect((await receive(siteManager.token, { projectId: assigned.id, date: '2026-12-09', amount: '50000' })).status).toBe(201);
    expect((await receive(siteManager.token, { projectId: other.id, date: '2026-12-09', amount: '50000' })).status).toBe(404);
    const options = (await c.get('/projects/options?permission=receipt.create')).body as { id: string }[];
    expect(options.map((o) => o.id)).toEqual([assigned.id]);
    // Site managers can update the stage of their projects only.
    const stages = (await c.get('/stages')).body as { id: string }[];
    expect((await c.post(`/projects/${assigned.id}/stage`, { stageId: stages[1]!.id, date: '2026-12-09' })).status).toBe(200);
    expect((await c.post(`/projects/${other.id}/stage`, { stageId: stages[1]!.id, date: '2026-12-09' })).status).toBe(404);
    // Receipts of other projects are hidden.
    const receipts = (await c.get('/receipts')).body.items as { project: { id: string } }[];
    expect(receipts.every((r) => r.project.id === assigned.id)).toBe(true);
    // Cannot create projects, quotations or reverse entries.
    expect((await c.get('/quotations')).status).toBe(403);
    expect((await c.post('/customers', { name: 'X' })).status).toBe(403);
  });

  it('a data-entry user records receipts but never sees contract values or balances', async () => {
    const c = client(app, dataEntry.token);
    const options = (await c.get('/projects/options')).body as Record<string, unknown>[];
    expect(options.length).toBeGreaterThan(2);
    expect(Object.keys(options[0]!).sort()).toEqual(['code', 'customerName', 'id', 'name', 'status']);
    expect((await c.get(`/projects/${assigned.id}`)).status).toBe(403);
    expect((await c.get(`/customers/${assigned.customer.id}/statement`)).status).toBe(403);
    const r = await receive(dataEntry.token, { projectId: other.id, date: '2026-12-09', amount: '25000' });
    expect(r.status).toBe(201);
    expect((await c.post(`/receipts/${r.body.id}/reverse`, { reason: 'mistake' }, newKey())).status).toBe(403);
  });

  it('MZS cannot reach Home Solution customers, quotations, projects or receipts by direct URL', async () => {
    const m = client(app, mzs.token);
    const hsReceipt = (await client(app, hs.token).get('/receipts')).body.items[0] as { id: string };
    const hsQuote = (await client(app, hs.token).get('/quotations')).body.items[0] as { id: string };
    expect((await m.get(`/customers/${assigned.customer.id}`)).status).toBe(404);
    expect((await m.get(`/projects/${assigned.id}`)).status).toBe(404);
    expect((await m.get(`/quotations/${hsQuote.id}`)).status).toBe(404);
    expect((await m.get(`/quotations/${hsQuote.id}/document?format=html`)).status).toBe(404);
    // MZS has no finance module, but sales is on: the receipt id is simply unknown.
    expect((await m.get(`/receipts/${hsReceipt.id}`)).status).toBe(404);
    expect((await receive(mzs.token, { projectId: assigned.id, date: '2026-12-09', amount: '1000' })).status).toBe(404);
    expect((await m.post(`/contracts/${assigned.contract!.id}/variations`, { date: '2026-12-09', description: 'probe', kind: 'addition', amount: '1' })).status).toBe(404);
    const mzsProjects = (await m.get('/projects/options')).body as unknown[];
    expect(mzsProjects).toEqual([]);
  });

  it('the database refuses to link a record to another company’s rows', async () => {
    const c = new pg.Client({ connectionString: APP_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(`select set_config('app.company_id', $1, true)`, [mzs.company.id]);
      expect((await c.query('select count(*)::int as n from project')).rows[0].n).toBe(0);
      expect((await c.query('select count(*)::int as n from client_receipt')).rows[0].n).toBe(0);
      await expect(
        c.query(`insert into project (company_id, code, name, customer_id) values ($1, 'PRJ-999', 'Injected', $2)`, [mzs.company.id, assigned.customer.id]),
      ).rejects.toThrow(/another company/);
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
  });

  it('a disabled module answers 404 for its routes', async () => {
    await client(app, platform).put(`/platform/companies/${mzs.company.id}/modules`, { modules: ['projects', 'teams'] });
    try {
      const fresh = (await login(app, 'owner@mzs-p2.test', 'owner-password-123')).accessToken;
      expect((await client(app, fresh).get('/quotations')).status).toBe(404);
      expect((await client(app, fresh).get('/receipts')).status).toBe(404);
      expect((await client(app, fresh).get('/projects')).status).toBe(200);
    } finally {
      await client(app, platform).put(`/platform/companies/${mzs.company.id}/modules`, { modules: ['projects', 'sales', 'teams'] });
    }
  });
});
