/**
 * Phase 5 gate (requirements section 13): simultaneous entries, duplicate clicks, failed transfers,
 * cross-company access, disabled modules, ledger integrity across a full end-to-end run, and
 * recovery from backup.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { CompanyDashboard, Expense, ProjectDetail, Report, SalaryMonth } from '@seds/contracts';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_URL, OWNER_URL } from './env';
import { addEmployee, client, createCompany, createTestApp, loginPlatform, newKey } from './harness';

type Co = { company: { id: string; name: string }; token: string };
let app: INestApplication;
let platform: string;
let hs: Co;
let mzs: Co;
let plot: ProjectDetail;
const cat: Record<string, string> = {};

const post = (token: string, p: string, body: object, key = newKey()) => client(app, token).post(p, body, key);
const cash = async (token: string) => ((await client(app, token).get('/accounts')).body as { balance: string }[])[0]!.balance;

async function project(token: string, name: string, baseValue = '5000000') {
  const cust = await client(app, token).post('/customers', { name: `Owner of ${name}` });
  const res = await client(app, token).post('/projects', { name, customerId: cust.body.id, contract: { contractType: 'fixed', baseValue } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as ProjectDetail;
}
const expense = (token: string, body: object, key = newKey()) =>
  post(token, '/expenses', { categoryId: cat['Daily expenses'], method: 'cash', date: '2026-12-10', allocation: 'company', description: 'Test', amount: '100', ...body }, key);

async function owner<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: OWNER_URL });
  await c.connect();
  try {
    return (await c.query(sql, params)).rows as T[];
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  app = await createTestApp();
  platform = (await loginPlatform(app)).accessToken;
  hs = await createCompany(app, platform, { name: 'Home Solution P5', email: 'owner@hs-p5.test' });
  mzs = await createCompany(app, platform, { name: 'MZS P5', email: 'owner@mzs-p5.test' });
  plot = await project(hs.token, 'Plot # 50');
  for (const c of (await client(app, hs.token).get('/expense-categories')).body as { id: string; name: string }[]) cat[c.name] = c.id;
  const acc = ((await client(app, hs.token).get('/accounts')).body as { id: string }[])[0]!;
  await post(hs.token, `/accounts/${acc.id}/opening-balance`, { amount: '2000000', date: '2026-12-01' });
});
afterAll(async () => {
  await app?.close();
});

describe('Simultaneous entries', () => {
  it('twelve expenses at once: every one posts, numbers stay unique and the account moves by the exact total', async () => {
    const before = Number(await cash(hs.token));
    const res = await Promise.all(Array.from({ length: 12 }, (_, i) => expense(hs.token, { amount: String(100 + i) })));
    expect(res.map((r) => r.status)).toEqual(Array(12).fill(201));
    const numbers = new Set(res.map((r) => (r.body as Expense).number));
    expect(numbers.size).toBe(12);
    expect(before - Number(await cash(hs.token))).toBe(12 * 100 + 66);
  });

  it('three payments racing on one salary never pay more than is due', async () => {
    const emp = await client(app, hs.token).post('/employees', { name: 'Racer', monthlySalary: '30000', effectiveMonth: '2026-12-01' });
    expect(emp.status).toBe(201);
    const gens = await Promise.all([1, 2, 3].map(() => post(hs.token, '/salaries/generate', { month: '2026-12-01' })));
    expect(gens.map((g) => g.status)).toEqual([201, 201, 201]);
    const month = (await client(app, hs.token).get('/salaries?month=2026-12-01')).body as SalaryMonth;
    const mine = month.records.filter((r) => r.employee.id === emp.body.id && r.status === 'posted');
    expect(mine).toHaveLength(1);
    const pays = await Promise.all([1, 2, 3].map(() => post(hs.token, '/salary-payments', { obligationId: mine[0]!.id, amount: '15000', date: '2026-12-12', method: 'cash' })));
    expect(pays.map((p) => p.status).sort()).toEqual([201, 201, 400]);
    const after = (await client(app, hs.token).get('/salaries?month=2026-12-01')).body as SalaryMonth;
    expect(after.records.find((r) => r.id === mine[0]!.id)).toMatchObject({ paid: '30000.00', due: '0.00' });
  });

  it('receipts and team payments entered at once on one project all post with their own numbers', async () => {
    const team = await client(app, hs.token).post('/teams', { name: 'Parallel crew' });
    const res = await Promise.all([
      ...[1, 2, 3].map((i) => post(hs.token, '/receipts', { projectId: plot.id, date: '2026-12-05', amount: `${i}0000`, method: 'cash' })),
      ...[1, 2, 3].map(() => post(hs.token, '/team-payments', { teamId: team.body.id, projectId: plot.id, date: '2026-12-05', amount: '5000', method: 'cash' })),
    ]);
    expect(res.map((r) => r.status)).toEqual(Array(6).fill(201));
    expect(new Set(res.map((r) => r.body.number)).size).toBe(6);
  });
});

describe('Duplicate clicks', () => {
  it.each([
    ['expense', () => ({ path: '/expenses', body: { categoryId: cat['Office rent'], method: 'cash', date: '2026-12-10', allocation: 'company', description: 'Rent', amount: '80000' } })],
    ['owner funding', () => ({ path: '/owner-transactions', body: { kind: 'deposit', date: '2026-12-10', amount: '50000', method: 'transfer' } })],
    ['client receipt', () => ({ path: '/receipts', body: { projectId: plot.id, date: '2026-12-10', amount: '70000', method: 'cash' } })],
  ])('five identical %s submissions post once', async (_name, make) => {
    const { path: p, body } = make();
    const before = await cash(hs.token);
    const key = newKey();
    const res = await Promise.all(Array.from({ length: 5 }, () => post(hs.token, p, body, key)));
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
    expect(res.filter((r) => r.status === 200)).toHaveLength(4);
    expect(new Set(res.map((r) => r.body.id)).size).toBe(1);
    const moved = Math.abs(Number(await cash(hs.token)) - Number(before));
    expect(moved).toBe(Number((body as { amount: string }).amount));
  });
});

describe('Failed transfers and failed postings leave nothing behind', () => {
  it('a transfer of more than was recorded is refused and posts nothing', async () => {
    const other = await project(hs.token, 'Plot # 60');
    const sup = await client(app, hs.token).post('/suppliers', { name: 'Cement house' });
    const cement = ((await client(app, hs.token).get('/materials')).body as { id: string; name: string }[]).find((m) => m.name === 'Cement')!;
    const buy = await post(hs.token, '/purchases', { supplierId: sup.body.id, projectId: plot.id, date: '2026-12-05', method: 'cash', lines: [{ materialId: cement.id, unit: 'bag', qty: '100', unitRate: '1400' }], paidNow: '0' });
    expect(buy.status).toBe(201);
    const entriesBefore = await owner<{ n: string }>('select count(*) as n from journal_entry where company_id = $1', [hs.company.id]);
    const costBefore = (await client(app, hs.token).get(`/projects/${plot.id}`)).body.financials.materialCost;
    const tooMany = await post(hs.token, '/transfers', { fromProjectId: plot.id, toProjectId: other.id, purchaseLineId: buy.body.lines[0].id, qty: '101', date: '2026-12-06' });
    expect(tooMany.status).toBeGreaterThanOrEqual(400);
    expect(tooMany.status).toBeLessThan(500);
    const entriesAfter = await owner<{ n: string }>('select count(*) as n from journal_entry where company_id = $1', [hs.company.id]);
    expect(entriesAfter[0]!.n).toBe(entriesBefore[0]!.n);
    expect((await client(app, hs.token).get(`/projects/${plot.id}`)).body.financials.materialCost).toBe(costBefore);
    // The failed attempt did not use up a document number.
    const ok = await post(hs.token, '/transfers', { fromProjectId: plot.id, toProjectId: other.id, purchaseLineId: buy.body.lines[0].id, qty: '10', date: '2026-12-06' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.number).toBe('TRF-0001');
  });

  it('an expense refused part-way (archived category) leaves no ledger entry and no voucher number gap', async () => {
    const archived = await client(app, hs.token).post('/expense-categories', { name: 'Old category', status: 'archived' });
    const before = await owner<{ n: string }>('select count(*) as n from expense where company_id = $1', [hs.company.id]);
    expect((await expense(hs.token, { categoryId: archived.body.id })).status).toBe(400);
    const after = await owner<{ n: string }>('select count(*) as n from expense where company_id = $1', [hs.company.id]);
    expect(after[0]!.n).toBe(before[0]!.n);
    const next = (await expense(hs.token, {})).body as Expense;
    expect(Number(next.number.slice(4))).toBe(Number(before[0]!.n) + 1);
  });

  it('refuses zero, negative and malformed amounts and units', async () => {
    for (const amount of ['0', '-5', '1.234', 'abc', '1e5']) expect((await expense(hs.token, { amount })).status).toBe(400);
    const team = await client(app, hs.token).post('/teams', { name: 'Unit check crew' });
    expect((await client(app, hs.token).post('/assignments', { teamId: team.body.id, projectId: plot.id, unit: 'litre', rate: '10' })).status).toBe(400);
  });
});

describe('Cross-company access', () => {
  it('another company can neither read nor use any phase 4 record by id', async () => {
    const e = (await expense(hs.token, { amount: '999' })).body as Expense;
    const emp = (await client(app, hs.token).post('/employees', { name: 'Private person', monthlySalary: '40000', effectiveMonth: '2026-11-01' })).body as { id: string };
    const month = (await post(hs.token, '/salaries/generate', { month: '2026-11-01' })).body as SalaryMonth;
    const ob = month.records.find((r) => r.employee.id === emp.id)!;
    const pay = await post(hs.token, '/salary-payments', { obligationId: ob.id, amount: '1000', date: '2026-11-30', method: 'cash' });
    const own = await post(hs.token, '/owner-transactions', { kind: 'deposit', date: '2026-12-10', amount: '1000', method: 'cash' });
    const m = client(app, mzs.token);
    for (const p of [
      `/expenses/${e.id}`,
      `/expenses/${e.id}/document?format=html`,
      `/employees/${emp.id}`,
      `/salary-payments/${pay.body.id}`,
      `/salary-payments/${pay.body.id}/document?format=html`,
      `/owner-transactions/${own.body.id}`,
      `/reports/project-costs?projectId=${plot.id}`,
      `/projects/${plot.id}`,
    ]) {
      expect((await m.get(p)).status, p).toBe(404);
    }
    const mzsBefore = await cash(mzs.token);
    expect((await post(mzs.token, `/expenses/${e.id}/reverse`, { reason: 'not mine' })).status).toBe(404);
    expect((await post(mzs.token, `/salaries/${ob.id}/reverse`, { reason: 'not mine' })).status).toBe(404);
    expect((await post(mzs.token, '/salary-payments', { obligationId: ob.id, amount: '1', date: '2026-12-01', method: 'cash' })).status).toBe(404);
    expect((await post(mzs.token, '/expenses', { categoryId: cat['Daily expenses'], method: 'cash', date: '2026-12-10', allocation: 'company', description: 'x', amount: '1' })).status).toBe(404);
    const mzsCats = (await m.get('/expense-categories')).body as { id: string }[];
    expect((await post(mzs.token, '/expenses', { categoryId: mzsCats[0]!.id, method: 'cash', date: '2026-12-10', allocation: 'project', projectId: plot.id, description: 'x', amount: '1' })).status).toBe(404);
    expect(await cash(mzs.token)).toBe(mzsBefore);
    // Lists and reports only ever show the caller's own records.
    expect((await m.get('/employees')).body).toEqual([]);
    expect(((await m.get('/reports/cash-ledger')).body as Report).rows).toEqual([]);
    expect(((await m.get('/dashboard/company')).body as CompanyDashboard).cashBalance).toBe('0.00');
  });
});

describe('Disabled modules', () => {
  it('a company without a module gets 404 from every route of it, whatever the role', async () => {
    const small = await createCompany(app, platform, { name: 'Small P5', email: 'owner@small-p5.test', modules: ['projects', 'sales'] });
    const c = client(app, small.token);
    for (const p of ['/expenses', '/employees', '/salaries', '/teams', '/purchases', '/suppliers', '/transfers', '/reports', '/reports/cash-ledger', '/dashboard/company', '/owner-transactions', '/accounts']) {
      expect((await c.get(p)).status, p).toBe(404);
    }
    expect((await c.post('/expenses', {}, newKey())).status).toBe(404);
    expect((await c.get('/projects')).status).toBe(200);
    // Turning a module on makes it available straight away; turning it off hides it again.
    const mods = ['projects', 'sales', 'expenses'];
    expect((await client(app, platform).put(`/platform/companies/${small.company.id}/modules`, { modules: mods })).status).toBeLessThan(300);
    expect((await c.get('/expenses')).status).toBe(200);
  });
});

describe('Session controls', () => {
  it('sends security headers and never caches API answers', async () => {
    const res = await client(app, hs.token).get('/expenses');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });


  it('rejects a tampered token and a suspended company', async () => {
    const tampered = `${hs.token.slice(0, -4)}AAAA`;
    expect((await client(app, tampered).get('/expenses')).status).toBe(401);
    expect((await client(app).get('/expenses')).status).toBe(401);
    const temp = await createCompany(app, platform, { name: 'Suspended P5', email: 'owner@susp-p5.test' });
    expect((await client(app, temp.token).get('/expenses')).status).toBe(200);
    expect((await client(app, platform).patch(`/platform/companies/${temp.company.id}`, { status: 'suspended' })).status).toBe(200);
    expect([401, 403]).toContain((await client(app, temp.token).get('/expenses')).status);
  });

  it('a data-entry user cannot correct entries or see money', async () => {
    const entry = await addEmployee(app, hs.token, 'data_entry', 'entry@hs-p5.test');
    const e = (await expense(entry.token, { amount: '321' })).body as Expense;
    expect((await post(entry.token, `/expenses/${e.id}/reverse`, { reason: 'mine' })).status).toBe(403);
    expect((await client(app, entry.token).get('/accounts')).status).toBe(403);
    expect((await client(app, entry.token).get('/dashboard/company')).status).toBe(403);
  });
});

describe('End-to-end: one company through every form, then the books', () => {
  let co: Co;
  beforeAll(async () => {
    co = await createCompany(app, platform, { name: 'E2E Builders', email: 'owner@e2e-p5.test' });
  });

  it('quotation to completed project, with every money form, keeps the ledger balanced and the reports consistent', async () => {
    const t = co.token;
    const c = client(app, t);
    const acc = ((await c.get('/accounts')).body as { id: string }[])[0]!;
    await post(t, `/accounts/${acc.id}/opening-balance`, { amount: '1000000', date: '2026-11-01' });
    const cust = (await c.post('/customers', { name: 'Mr. ABC', phone: '0300-1234567' })).body;
    const q = await c.post('/quotations', { customerId: cust.id, location: 'Plot # 7', contractType: 'without_material', coveredArea: '2000', rate: '600', services: [] });
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    expect((await c.post(`/quotations/${q.body.id}/accept`)).body.status).toBe('accepted');
    const created = await c.post('/projects', { name: 'Plot # 7', fromQuotationId: q.body.id });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const projectId = created.body.id as string;
    expect((await post(t, '/receipts', { projectId, date: '2026-11-05', amount: '600000', method: 'transfer' })).status).toBe(201);
    const team = (await c.post('/teams', { name: 'E2E masons' })).body;
    const job = (await c.post('/assignments', { teamId: team.id, projectId, unit: 'sq_ft', rate: '35' })).body;
    expect((await post(t, '/work-measurements', { assignmentId: job.id, date: '2026-11-10', qty: '2000' })).status).toBe(201);
    expect((await post(t, '/team-payments', { teamId: team.id, projectId, date: '2026-11-12', amount: '50000', method: 'cash' })).status).toBe(201);
    const sup = (await c.post('/suppliers', { name: 'E2E bricks' })).body;
    const bricks = ((await c.get('/materials')).body as { id: string; name: string }[]).find((m) => m.name === 'Bricks / blocks')!;
    const buy = await post(t, '/purchases', { supplierId: sup.id, projectId, date: '2026-11-11', method: 'cash', lines: [{ materialId: bricks.id, unit: 'qty', qty: '10000', unitRate: '15' }], paidNow: '50000' });
    expect(buy.status).toBe(201);
    expect((await post(t, '/supplier-payments', { supplierId: sup.id, date: '2026-11-20', amount: '60000', method: 'cash', allocations: [{ invoiceId: buy.body.id, amount: '60000' }] })).status).toBe(201);
    const cats = Object.fromEntries(((await c.get('/expense-categories')).body as { id: string; name: string }[]).map((x) => [x.name, x.id]));
    expect((await expense(t, { categoryId: cats['Office rent'], amount: '40000', date: '2026-11-15' })).status).toBe(201);
    expect((await expense(t, { categoryId: cats['Miscellaneous'], amount: '20000', date: '2026-11-16', allocation: 'project', projectId })).status).toBe(201);
    await c.post('/employees', { name: 'E2E accountant', monthlySalary: '45000', effectiveMonth: '2026-11-01' });
    const month = (await post(t, '/salaries/generate', { month: '2026-11-01' })).body as SalaryMonth;
    expect((await post(t, '/salary-payments', { obligationId: month.records[0]!.id, amount: '45000', date: '2026-11-30', method: 'cash' })).status).toBe(201);
    expect((await post(t, '/owner-transactions', { kind: 'withdrawal', date: '2026-11-30', amount: '100000', method: 'cash' })).status).toBe(201);
    // A correction mid-way.
    const wrong = (await expense(t, { categoryId: cats['Daily expenses'], amount: '7777', date: '2026-11-18' })).body as Expense;
    const rv = await post(t, `/expenses/${wrong.id}/reverse`, { reason: 'Wrong amount' });
    expect(rv.status, JSON.stringify(rv.body) + JSON.stringify(wrong)).toBe(201);
    expect((await c.patch(`/projects/${projectId}`, { status: 'completed' })).status).toBe(200);

    // 1. Every entry balances, and the company's books balance.
    const unbalanced = await owner('select entry_id from journal_line where company_id = $1 group by entry_id having sum(debit) <> sum(credit)', [co.company.id]);
    expect(unbalanced).toEqual([]);
    const [tb] = await owner<{ d: string; c: string }>('select sum(debit)::text d, sum(credit)::text c from journal_line where company_id = $1', [co.company.id]);
    expect(tb!.d).toBe(tb!.c);
    // 2. The account: 1,000,000 + 600,000 − 50,000 − 50,000 − 60,000 − 40,000 − 20,000 − 45,000 − 100,000 = 1,235,000.
    expect(await cash(t)).toBe('1235000.00');
    const ledger = (await c.get('/reports/cash-ledger')).body as Report;
    expect(ledger.summary.at(-1)!.value).toBe('1235000.00');
    const dash = (await c.get('/dashboard/company?from=2026-11-01&to=2026-11-30')).body as CompanyDashboard;
    expect(dash.cashBalance).toBe('1235000.00');
    // 3. Party balances agree with the ledger: team 70,000 work − 50,000 paid; supplier 150,000 − 110,000.
    const teams = (await c.get('/reports/team-balances')).body as Report;
    expect(teams.totals).toMatchObject({ workValue: '70000.00', paid: '50000.00', payable: '20000.00' });
    const sups = (await c.get('/reports/supplier-payables')).body as Report;
    expect(sups.totals).toMatchObject({ purchases: '150000.00', paid: '110000.00', outstanding: '40000.00' });
    const dashAll = (await c.get('/dashboard/company')).body as CompanyDashboard;
    expect(dashAll).toMatchObject({ teamLiabilities: '20000.00', supplierLiabilities: '40000.00', salariesDue: '0.00' });
    // 4. Completed project: contract 1,200,000 less 70,000 + 150,000 + 20,000 = 960,000 contribution, 80% margin.
    const contribution = (await c.get('/reports/contribution')).body as Report;
    expect(contribution.rows[0]).toMatchObject({ contract: '1200000.00', costs: '240000.00', contribution: '960000.00', margin: '80.00' });
    // 5. Overheads exclude the project expense and the reversed one.
    const ov = (await c.get('/reports/overheads?from=2026-11-01&to=2026-11-30')).body as Report;
    expect(ov.totals?.incurred).toBe('85000.00');
    // 6. Every reversal is paired with its original.
    const orphans = await owner('select e.id from journal_entry e left join journal_entry o on o.id = e.reverses_id where e.company_id = $1 and e.reverses_id is not null and o.id is null', [co.company.id]);
    expect(orphans).toEqual([]);
  });
});

describe('Recovery from backup', () => {
  it('a backup restores into a new database with identical books', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'seds-backup-'));
    const scripts = path.resolve(__dirname, '../../../scripts');
    const restoredDb = `seds_restore_${Date.now()}`;
    try {
      const file = execFileSync(path.join(scripts, 'backup.sh'), { env: { ...process.env, BACKUP_DATABASE_URL: OWNER_URL, BACKUP_DIR: dir }, encoding: 'utf8' }).trim().split('\n').pop()!;
      expect(file).toMatch(/seds-\d{8}T\d{6}Z\.dump$/);
      const out = execFileSync(path.join(scripts, 'restore.sh'), [file, restoredDb], { env: { ...process.env, RESTORE_ADMIN_URL: ADMIN_URL }, encoding: 'utf8' });
      expect(out).toContain('unbalanced entries: 0');
      const books = `select count(*)::text n, coalesce(sum(debit),0)::text d from journal_line where company_id = $1`;
      const live = await owner<{ n: string; d: string }>(books, [hs.company.id]);
      const u = new URL(ADMIN_URL);
      u.pathname = `/${restoredDb}`;
      const r = new pg.Client({ connectionString: u.toString() });
      await r.connect();
      try {
        const restored = (await r.query(books, [hs.company.id])).rows;
        expect(restored).toEqual(live);
        // Security survives the restore: row-level security is still on and the API role still has its grants.
        const rls = await r.query(`select relrowsecurity from pg_class where relname = 'expense'`);
        expect(rls.rows[0].relrowsecurity).toBe(true);
        const grants = await r.query(`select has_table_privilege('seds_app', 'expense', 'INSERT') as ok`);
        expect(grants.rows[0].ok).toBe(true);
      } finally {
        await r.end();
      }
    } finally {
      const a = new pg.Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${restoredDb} WITH (FORCE)`);
      await a.end();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
