/**
 * Phase 3 gate: teams and team payments, purchases and suppliers, material transfers.
 * Each block maps to an "Owner review / developer test" in the requirements (sections 07 to 09).
 */
import type { INestApplication } from '@nestjs/common';
import type { Assignment, ProjectDetail, Purchase, Supplier, SupplierPayment, SupplierStatement, Team, TeamLedger, TeamPayment, Transfer, TransferSource } from '@seds/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, client, createCompany, createTestApp, loginPlatform, newKey } from './harness';

let app: INestApplication;
let hs: { company: { id: string }; token: string };
let mzs: { company: { id: string }; token: string };
let plot44: ProjectDetail;
let plot50: ProjectDetail;
let project45: ProjectDetail;
let mzsProject: ProjectDetail;
const catalog: Record<string, string> = {};

const CONTRACT = { contractType: 'fixed', baseValue: '5000000' };

async function project(token: string, name: string) {
  const cust = await client(app, token).post('/customers', { name: `Owner of ${name}` });
  const res = await client(app, token).post('/projects', { name, customerId: cust.body.id, contract: CONTRACT });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as ProjectDetail;
}

const fin = async (token: string, id: string) => (await client(app, token).get(`/projects/${id}`)).body.financials as ProjectDetail['financials'] & {};
const cash = async (token: string) => ((await client(app, token).get('/accounts')).body as { balance: string }[])[0]!.balance;
const post = (token: string, path: string, body: object, key = newKey()) => client(app, token).post(path, body, key);

beforeAll(async () => {
  app = await createTestApp();
  const platform = (await loginPlatform(app)).accessToken;
  hs = await createCompany(app, platform, { name: 'Home Solution P3', email: 'owner@hs-p3.test' });
  mzs = await createCompany(app, platform, { name: 'MZS P3', email: 'owner@mzs-p3.test' });
  plot44 = await project(hs.token, 'Plot # 44');
  plot50 = await project(hs.token, 'Plot # 50');
  project45 = await project(hs.token, 'Project # 45');
  mzsProject = await project(mzs.token, 'MZS Plot # 9');
  const trades = (await client(app, hs.token).get('/trade-categories')).body as { id: string; name: string }[];
  const mats = (await client(app, hs.token).get('/materials')).body as { id: string; name: string }[];
  for (const x of [...trades, ...mats]) catalog[x.name] = x.id;
});

afterAll(async () => {
  await app?.close();
});

async function team(name: string, category: string, token = hs.token) {
  const res = await client(app, token).post('/teams', { name, categoryId: catalog[category] ?? null, leader: 'Ustad Akram', phone: '0300-1112223' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Team;
}
async function assign(teamId: string, projectId: string, unit: string, rate: string | null, token = hs.token) {
  const res = await client(app, token).post('/assignments', { teamId, projectId, unit, rate });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Assignment;
}
async function work(assignmentId: string, body: object, token = hs.token) {
  const res = await post(token, '/work-measurements', { assignmentId, date: '2026-12-10', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body;
}
async function payTeam(teamId: string, projectId: string, amount: string, token = hs.token, key = newKey()) {
  return post(token, '/team-payments', { teamId, projectId, amount, date: '2026-12-11', method: 'cash', workReference: 'Ground-floor slab' }, key);
}

describe('07A Teams: one steel fixer on two plots at different rates', () => {
  it('keeps separate job records and a consolidated ledger', async () => {
    const steel = await team('Akram steel fixers', 'Steel fixing');
    expect(steel.code).toBe('TEAM-001');
    const a44 = await assign(steel.id, plot44.id, 'tonne', '12000');
    const a50 = await assign(steel.id, plot50.id, 'tonne', '12500');
    const a45 = await assign(steel.id, project45.id, 'tonne', '12000');
    expect(a44.id).not.toBe(a50.id);

    await work(a44.id, { qty: '8' }); // 96,000
    await work(a50.id, { qty: '11.52' }); // 144,000
    await work(a45.id, { qty: '7' }); // 84,000
    for (const [p, amount] of [[plot44, '70000'], [plot50, '100000'], [project45, '30000']] as const) {
      expect((await payTeam(steel.id, p.id, amount)).status).toBe(201);
    }

    const ledger = (await client(app, hs.token).get(`/teams/${steel.id}/ledger`)).body as TeamLedger;
    const row = (code: string) => ledger.projects.find((p) => p.project.code === code)!;
    expect(row(plot44.code)).toMatchObject({ workValue: '96000.00', paid: '70000.00', balance: '26000.00' });
    expect(row(plot50.code)).toMatchObject({ workValue: '144000.00', paid: '100000.00', balance: '44000.00' });
    expect(row(project45.code)).toMatchObject({ workValue: '84000.00', paid: '30000.00', balance: '54000.00' });
    expect(ledger.total).toMatchObject({ workValue: '324000.00', paid: '200000.00', balance: '124000.00' });
    expect(ledger.entries).toHaveLength(6);

    const list = (await client(app, hs.token).get(`/assignments?teamId=${steel.id}`)).body as Assignment[];
    expect(list.map((a) => a.rate).sort()).toEqual(['12000.00', '12000.00', '12500.00']);
  });

  it('calculates the other trades: shuttering, brickwork and a fixed machinery job', async () => {
    const p = await project(hs.token, 'Plot # 70');
    const shut = await assign((await team('Shuttering team', 'Shuttering')).id, p.id, 'sq_ft', '45');
    const brick = await assign((await team('Brick team', 'Brickwork / Chunai')).id, p.id, 'sq_ft', '35');
    const mach = await assign((await team('Excavator hire', 'Machinery')).id, p.id, 'fixed', null);
    expect((await work(shut.id, { qty: '2000' })).amount).toBe('90000.00');
    expect((await work(brick.id, { qty: '2000' })).amount).toBe('70000.00');
    expect((await work(mach.id, { amount: '25000' })).amount).toBe('25000.00');
    const bad = await post(hs.token, '/work-measurements', { assignmentId: mach.id, date: '2026-12-10', qty: '3' });
    expect(bad.status).toBe(400);
    expect((await fin(hs.token, p.id)).teamCost).toBe('185000.00');
  });
});

describe('07B Team payment calculations: advance, work, further payment', () => {
  it('keeps the work cost at Rs. 96,000 (not 146,000) and leaves a balance of Rs. 46,000', async () => {
    const p = await project(hs.token, 'Plot # 80');
    const t = await team('Steel fixer B', 'Steel fixing');
    const a = await assign(t.id, p.id, 'tonne', '12000');
    const before = await cash(hs.token);

    const adv = (await payTeam(t.id, p.id, '20000')).body as TeamPayment;
    expect(adv.advance).toBe('20000.00');
    expect((await fin(hs.token, p.id)).teamCost).toBe('0.00');

    const w = await work(a.id, { qty: '8' });
    expect(w.amount).toBe('96000.00');
    expect(w.advanceApplied).toBe('20000.00');

    const pay = (await payTeam(t.id, p.id, '30000')).body as TeamPayment;
    expect(pay.appliedToPayable).toBe('30000.00');

    const f = await fin(hs.token, p.id);
    expect(f.teamCost).toBe('96000.00');
    expect(f.teamPayable).toBe('46000.00');
    const ledger = (await client(app, hs.token).get(`/teams/${t.id}/ledger`)).body as TeamLedger;
    expect(ledger.total).toMatchObject({ workValue: '96000.00', paid: '50000.00', payable: '46000.00', advance: '0.00', balance: '46000.00' });
    expect(Number(before) - Number(await cash(hs.token))).toBe(50000);

    // The voucher carries team, project, work reference, amount, method and who entered it.
    const doc = await client(app, hs.token).get(`/team-payments/${pay.id}/document?format=html`);
    expect(doc.status).toBe(200);
    expect(doc.text).toContain('Steel fixer B');
    expect(doc.text).toContain('Ground-floor slab');
    expect(doc.text).toContain('30,000');
  });

  it('holds an overpayment as an advance, never a negative liability, and keeps it so after a correction', async () => {
    const p = await project(hs.token, 'Plot # 81');
    const t = await team('Plaster team', 'Plaster');
    const a = await assign(t.id, p.id, 'sq_ft', '20');
    const w = await work(a.id, { qty: '1000' }); // 20,000
    const pay = (await payTeam(t.id, p.id, '25000')).body as TeamPayment;
    expect(pay).toMatchObject({ appliedToPayable: '20000.00', advance: '5000.00' });
    // Reversing the work leaves the whole 25,000 as an advance (not a payable of -20,000).
    const rev = await post(hs.token, `/work-measurements/${w.id}/reverse`, { reason: 'Wrong plot' });
    expect(rev.status).toBe(201);
    const ledger = (await client(app, hs.token).get(`/teams/${t.id}/ledger`)).body as TeamLedger;
    expect(ledger.total).toMatchObject({ workValue: '0.00', payable: '0.00', advance: '25000.00', balance: '-25000.00' });
  });

  it('posts a payment exactly once for a repeated request', async () => {
    const p = await project(hs.token, 'Plot # 82');
    const t = await team('Electric team', 'Electrical / plumbing');
    const key = newKey();
    const a = await payTeam(t.id, p.id, '10000', hs.token, key);
    const b = await payTeam(t.id, p.id, '10000', hs.token, key);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
    const ledger = (await client(app, hs.token).get(`/teams/${t.id}/ledger`)).body as TeamLedger;
    expect(ledger.total.paid).toBe('10000.00');
  });
});

async function supplier(name: string, token = hs.token, kind = 'material') {
  const res = await client(app, token).post('/suppliers', { name, kind, phone: '042-1234567' });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as Supplier;
}
async function purchase(token: string, body: object, key = newKey()) {
  return post(token, '/purchases', { date: '2026-12-05', method: 'cash', ...body }, key);
}

describe('08A Material purchase: 200 cement bags with delivery, part paid', () => {
  let cementInvoice: Purchase;

  it('adds Rs. 285,000 to project cost, takes Rs. 100,000 from the account and leaves Rs. 185,000 payable', async () => {
    const s = await supplier('Lucky Cement Traders');
    expect(s.code).toBe('SUP-001');
    const before = await cash(hs.token);
    const costBefore = (await fin(hs.token, plot44.id)).materialCost;
    const res = await purchase(hs.token, {
      supplierId: s.id,
      projectId: plot44.id,
      invoiceRef: 'INV-7781',
      lines: [{ materialId: catalog['Cement'], unit: 'bag', qty: '200', unitRate: '1400' }],
      deliveryCharge: '5000',
      paidNow: '100000',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    cementInvoice = res.body;
    expect(cementInvoice).toMatchObject({ subtotal: '280000.00', total: '285000.00', paidNow: '100000.00', outstanding: '185000.00' });
    const f = await fin(hs.token, plot44.id);
    expect(Number(f.materialCost) - Number(costBefore)).toBe(285000);
    expect(Number(before) - Number(await cash(hs.token))).toBe(100000);
    const sup = (await client(app, hs.token).get(`/suppliers/${s.id}`)).body as Supplier;
    expect(sup.balance).toMatchObject({ purchases: '285000.00', paid: '100000.00', outstanding: '185000.00' });
  });

  it('records transport from a separate provider against that provider only', async () => {
    const lucky = (await client(app, hs.token).get('/suppliers?q=Lucky')).body.items[0] as Supplier;
    const truck = await supplier('Ali Goods Transport', hs.token, 'transport');
    const res = await purchase(hs.token, { supplierId: truck.id, projectId: plot44.id, lines: [], deliveryCharge: '8000', paidNow: '0' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await client(app, hs.token).get(`/suppliers/${truck.id}`)).body.balance.outstanding).toBe('8000.00');
    expect((await client(app, hs.token).get(`/suppliers/${lucky.id}`)).body.balance.outstanding).toBe('185000.00');
  });

  it('rejects a purchase on a project of another company', async () => {
    const s = await supplier('Cross check supplier');
    const res = await purchase(hs.token, { supplierId: s.id, projectId: mzsProject.id, lines: [{ materialId: catalog['Cement'], unit: 'bag', qty: '1', unitRate: '1400' }], paidNow: '0' });
    expect(res.status).toBe(404);
  });

  it('records a return against the original invoice: cost and supplier balance both fall', async () => {
    const before = (await fin(hs.token, plot44.id)).materialCost;
    const res = await post(hs.token, '/purchase-returns', { purchaseLineId: cementInvoice.lines[0]!.id, date: '2026-12-06', qty: '10', reason: 'Damaged bags' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body).toMatchObject({ returned: '14000.00', outstanding: '171000.00' });
    expect(Number(before) - Number((await fin(hs.token, plot44.id)).materialCost)).toBe(14000);
    const ret = (res.body as Purchase).returns[0]!;
    expect((await post(hs.token, `/purchase-returns/${ret.id}/reverse`, { reason: 'Bags were fine' })).status).toBe(201);
    expect((await client(app, hs.token).get(`/purchases/${cementInvoice.id}`)).body.outstanding).toBe('185000.00');
  });
});

describe('08B Supplier accounts: purchases across sites and one consolidated payment', () => {
  let s: Supplier;
  let invoices: Purchase[];

  it('shows purchases of Rs. 1,150,000, payments of Rs. 850,000 and Rs. 300,000 outstanding', async () => {
    s = await supplier('Punjab Building Materials');
    const buy = async (projectId: string, material: string, unit: string, qty: string, rate: string) =>
      (await purchase(hs.token, { supplierId: s.id, projectId, lines: [{ materialId: catalog[material], unit, qty, unitRate: rate }], paidNow: '0' })).body as Purchase;
    invoices = [
      await buy(plot44.id, 'Steel / Saria', 'tonne', '2', '225000'), // 450,000
      await buy(plot50.id, 'Cement', 'bag', '200', '1400'), // 280,000
      await buy(plot50.id, 'Bricks / blocks', 'qty', '20000', '15'), // 300,000
      await buy(plot44.id, 'Sand / Rait', 'cu_ft', '1500', '80'), // 120,000
    ];
    expect(invoices.map((i) => i.total)).toEqual(['450000.00', '280000.00', '300000.00', '120000.00']);
    // One consolidated payment of 850,000 allocated to three invoices on two sites.
    const pay = await post(hs.token, '/supplier-payments', {
      supplierId: s.id,
      date: '2026-12-08',
      amount: '850000',
      method: 'transfer',
      reference: 'HBL-5521',
      allocations: [
        { invoiceId: invoices[0]!.id, amount: '450000' },
        { invoiceId: invoices[1]!.id, amount: '280000' },
        { invoiceId: invoices[3]!.id, amount: '120000' },
      ],
    });
    expect(pay.status, JSON.stringify(pay.body)).toBe(201);
    const bal = ((await client(app, hs.token).get(`/suppliers/${s.id}`)).body as Supplier).balance!;
    expect(bal).toMatchObject({ purchases: '1150000.00', paid: '850000.00', outstanding: '300000.00' });
  });

  it('a payment of Rs. 100,000 reduces the liability to Rs. 200,000 without changing purchase costs', async () => {
    const cost44 = (await fin(hs.token, plot44.id)).materialCost;
    const cost50 = (await fin(hs.token, plot50.id)).materialCost;
    const pay = await post(hs.token, '/supplier-payments', { supplierId: s.id, date: '2026-12-09', amount: '100000', method: 'cash', allocations: [{ invoiceId: invoices[2]!.id, amount: '100000' }] });
    expect(pay.status).toBe(201);
    const bal = ((await client(app, hs.token).get(`/suppliers/${s.id}`)).body as Supplier).balance!;
    expect(bal).toMatchObject({ purchases: '1150000.00', paid: '950000.00', outstanding: '200000.00' });
    expect((await fin(hs.token, plot44.id)).materialCost).toBe(cost44);
    expect((await fin(hs.token, plot50.id)).materialCost).toBe(cost50);

    const st = (await client(app, hs.token).get(`/suppliers/${s.id}/statement`)).body as SupplierStatement;
    expect(st.rows.at(-1)!.balance).toBe('200000.00');
    expect(st.openInvoices).toHaveLength(1);
    expect(st.openInvoices[0]!.outstanding).toBe('200000.00');
    const doc = await client(app, hs.token).get(`/supplier-payments/${pay.body.id}/document?format=html`);
    expect(doc.status).toBe(200);
    expect(doc.text).toContain('Supplier payment voucher');
  });

  it('holds an unallocated payment as an advance and applies it to an invoice later', async () => {
    const pay = (await post(hs.token, '/supplier-payments', { supplierId: s.id, date: '2026-12-10', amount: '50000', method: 'cash' })).body as SupplierPayment;
    expect(pay.unallocated).toBe('50000.00');
    let bal = ((await client(app, hs.token).get(`/suppliers/${s.id}`)).body as Supplier).balance!;
    expect(bal).toMatchObject({ outstanding: '200000.00', advance: '50000.00', balance: '150000.00' });
    const applied = await post(hs.token, `/supplier-payments/${pay.id}/apply`, { allocations: [{ invoiceId: invoices[2]!.id, amount: '50000' }] });
    expect(applied.status, JSON.stringify(applied.body)).toBe(201);
    expect(applied.body.unallocated).toBe('0.00');
    bal = ((await client(app, hs.token).get(`/suppliers/${s.id}`)).body as Supplier).balance!;
    expect(bal).toMatchObject({ outstanding: '150000.00', advance: '0.00' });
    // Reversing the payment restores the invoice balance and leaves no negative advance.
    expect((await post(hs.token, `/supplier-payments/${pay.id}/reverse`, { reason: 'Cheque bounced' })).status).toBe(201);
    bal = ((await client(app, hs.token).get(`/suppliers/${s.id}`)).body as Supplier).balance!;
    expect(bal).toMatchObject({ outstanding: '200000.00', advance: '0.00' });
    expect((await client(app, hs.token).get(`/purchases/${invoices[2]!.id}`)).body.outstanding).toBe('200000.00');
  });

  it('refuses to allocate more than an invoice still owes, and refuses to reverse a paid purchase', async () => {
    const over = await post(hs.token, '/supplier-payments', { supplierId: s.id, date: '2026-12-10', amount: '300000', method: 'cash', allocations: [{ invoiceId: invoices[2]!.id, amount: '300000' }] });
    expect(over.status).toBe(400);
    const rev = await post(hs.token, `/purchases/${invoices[0]!.id}/reverse`, { reason: 'test' });
    expect(rev.status).toBe(409);
  });
});

describe('09 Material transfers between projects', () => {
  let src: TransferSource;
  let transfer: Transfer;
  let cementOn60: Purchase;
  let p60: ProjectDetail;
  let p61: ProjectDetail;

  beforeAll(async () => {
    p60 = await project(hs.token, 'Plot # 60');
    p61 = await project(hs.token, 'Plot # 61');
    const s = await supplier('Transfer test supplier');
    cementOn60 = (await purchase(hs.token, { supplierId: s.id, projectId: p60.id, lines: [{ materialId: catalog['Cement'], unit: 'bag', qty: '200', unitRate: '1400' }], paidNow: '0' })).body;
  });

  it('moves 50 bags × Rs. 1,400 = Rs. 70,000 from one plot to another, company total unchanged', async () => {
    const sources = (await client(app, hs.token).get(`/projects/${p60.id}/transfer-sources`)).body as TransferSource[];
    src = sources.find((x) => x.purchaseLineId === cementOn60.lines[0]!.id)!;
    expect(src.recordedAvailable).toBe('200.000');
    const before = await cash(hs.token);
    expect((await fin(hs.token, p60.id)).materialCost).toBe('280000.00');
    expect((await fin(hs.token, p61.id)).materialCost).toBe('0.00');

    const res = await post(hs.token, '/transfers', { fromProjectId: p60.id, toProjectId: p61.id, purchaseLineId: src.purchaseLineId, qty: '50', date: '2026-12-12', remarks: 'Leftover after slab' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    transfer = res.body;
    expect(transfer).toMatchObject({ value: '70000.00', unitCost: '1400.00', number: 'TRF-0001' });
    expect((await fin(hs.token, p60.id)).materialCost).toBe('210000.00');
    expect((await fin(hs.token, p61.id)).materialCost).toBe('70000.00');
    expect(await cash(hs.token)).toBe(before);
    // No new supplier purchase or payment.
    const sup = (await client(app, hs.token).get(`/suppliers/${cementOn60.supplier.id}`)).body as Supplier;
    expect(sup.balance).toMatchObject({ purchases: '280000.00', paid: '0.00' });
  });

  it('refuses a transfer to the same project, more than the recorded quantity, or to another company', async () => {
    const same = await post(hs.token, '/transfers', { fromProjectId: p60.id, toProjectId: p60.id, purchaseLineId: src.purchaseLineId, qty: '5', date: '2026-12-12' });
    expect(same.status).toBe(400);
    const tooMuch = await post(hs.token, '/transfers', { fromProjectId: p60.id, toProjectId: p61.id, purchaseLineId: src.purchaseLineId, qty: '151', date: '2026-12-12' });
    expect(tooMuch.status).toBe(400);
    const cross = await post(hs.token, '/transfers', { fromProjectId: p60.id, toProjectId: mzsProject.id, purchaseLineId: src.purchaseLineId, qty: '5', date: '2026-12-12' });
    expect(cross.status).toBe(400);
    // MZS cannot see or use Home Solution's purchase line.
    const mzsTry = await post(mzs.token, '/transfers', { fromProjectId: mzsProject.id, toProjectId: mzsProject.id === p60.id ? p61.id : mzsProject.id, purchaseLineId: src.purchaseLineId, qty: '5', date: '2026-12-12' });
    expect(mzsTry.status).toBe(400);
    expect((await client(app, mzs.token).get(`/transfers/${transfer.id}`)).status).toBe(404);
  });

  it('reverses the transfer as one linked correction', async () => {
    const res = await post(hs.token, `/transfers/${transfer.id}/reverse`, { reason: 'Entered against the wrong plot' });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('reversed');
    expect((await fin(hs.token, p60.id)).materialCost).toBe('280000.00');
    expect((await fin(hs.token, p61.id)).materialCost).toBe('0.00');
    const entry = (await client(app, hs.token).get(`/entries/${res.body.reversalEntryId}`)).body;
    expect(entry.reversesId).toBe(transfer.journalEntryId);
    expect(entry.lines).toHaveLength(2);
    expect((await post(hs.token, `/transfers/${transfer.id}/reverse`, { reason: 'again' })).status).toBe(409);
  });
});

describe('Access: modules and project scope', () => {
  it('a site manager enters purchases and team payments only on assigned projects', async () => {
    const sm = await addEmployee(app, hs.token, 'site_manager', 'sm@hs-p3.test');
    expect((await client(app, hs.token).put(`/users/${sm.id}/projects`, { projectIds: [plot44.id] })).status).toBe(200);
    const s = (await client(app, hs.token).get('/suppliers?q=Lucky')).body.items[0] as Supplier;
    const ok = await purchase(sm.token, { supplierId: s.id, projectId: plot44.id, lines: [{ materialId: catalog['Cement'], unit: 'bag', qty: '10', unitRate: '1400' }], paidNow: '0' });
    expect(ok.status).toBe(201);
    const no = await purchase(sm.token, { supplierId: s.id, projectId: plot50.id, lines: [{ materialId: catalog['Cement'], unit: 'bag', qty: '10', unitRate: '1400' }], paidNow: '0' });
    expect(no.status).toBe(404);
    const list = (await client(app, sm.token).get('/purchases')).body.items as { project: { id: string } }[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((p) => p.project.id === plot44.id)).toBe(true);
    // A site manager cannot create teams (team.manage) but can pay a team on an assigned project.
    expect((await client(app, sm.token).post('/teams', { name: 'Not allowed' })).status).toBe(403);
    const steel = (await client(app, hs.token).get('/teams?q=Akram')).body.items[0] as Team;
    expect((await payTeam(steel.id, plot44.id, '1000', sm.token)).status).toBe(201);
    expect((await payTeam(steel.id, plot50.id, '1000', sm.token)).status).toBe(404);
    // A site manager's supplier payment cannot leave an unallocated advance.
    const adv = await post(sm.token, '/supplier-payments', { supplierId: s.id, date: '2026-12-10', amount: '1000', method: 'cash' });
    expect(adv.status).toBe(400);
  });

  it('a data-entry clerk sees names to pick but no team or supplier balances', async () => {
    const de = await addEmployee(app, hs.token, 'data_entry', 'de@hs-p3.test');
    const teams = (await client(app, de.token).get('/teams')).body.items as Team[];
    expect(teams.length).toBeGreaterThan(0);
    expect(teams.every((t) => t.balance === null)).toBe(true);
    const sups = (await client(app, de.token).get('/suppliers')).body.items as Supplier[];
    expect(sups.every((s) => s.balance === null)).toBe(true);
    const steel = teams.find((t) => t.name === 'Akram steel fixers')!;
    expect((await client(app, de.token).get(`/teams/${steel.id}/ledger`)).status).toBe(403);
  });

  it('a company without the purchasing module cannot reach purchases', async () => {
    const platform = (await loginPlatform(app)).accessToken;
    const small = await createCompany(app, platform, { name: 'Small P3', email: 'owner@small-p3.test', modules: ['projects', 'sales', 'teams'] });
    expect((await client(app, small.token).get('/purchases')).status).toBe(404);
    expect((await client(app, small.token).get('/teams')).status).toBe(200);
  });
});
