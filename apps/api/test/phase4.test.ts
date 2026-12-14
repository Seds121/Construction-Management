/**
 * Phase 4 gate: company expenses, salaries, the company account, reports, dashboards and exports.
 * Each block maps to an "Owner review / developer test" in the requirements (sections 10 to 12).
 */
import type { INestApplication } from '@nestjs/common';
import type { CompanyDashboard, Employee, Expense, ProjectDetail, Report, SalaryMonth, SalaryPayment } from '@seds/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, client, createCompany, createTestApp, loginPlatform, newKey } from './harness';

type Co = { company: { id: string; name: string }; token: string };
let app: INestApplication;
let platform: string;

beforeAll(async () => {
  app = await createTestApp();
  platform = (await loginPlatform(app)).accessToken;
});
afterAll(async () => {
  await app?.close();
});

const post = (token: string, path: string, body: object, key = newKey()) => client(app, token).post(path, body, key);
const cash = async (token: string) => ((await client(app, token).get('/accounts')).body as { balance: string }[])[0]!.balance;
const fin = async (token: string, id: string) => (await client(app, token).get(`/projects/${id}`)).body.financials as NonNullable<ProjectDetail['financials']>;
const report = async (token: string, key: string, q = '') => {
  const res = await client(app, token).get(`/reports/${key}${q ? `?${q}` : ''}`);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Report;
};
const summary = (r: Report, label: string) => r.summary.find((s) => s.label === label)?.value;

async function project(token: string, name: string, baseValue = '5000000') {
  const cust = await client(app, token).post('/customers', { name: `Owner of ${name}` });
  const res = await client(app, token).post('/projects', { name, customerId: cust.body.id, contract: { contractType: 'fixed', baseValue } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as ProjectDetail;
}
async function categories(token: string) {
  const list = (await client(app, token).get('/expense-categories')).body as { id: string; name: string }[];
  return Object.fromEntries(list.map((c) => [c.name, c.id])) as Record<string, string>;
}
async function expense(token: string, body: object, key = newKey()) {
  return post(token, '/expenses', { method: 'cash', date: '2026-12-10', allocation: 'company', description: 'Expense', ...body }, key);
}
/** Team work at a fixed amount on a project (so project team cost rises by exactly that amount). */
async function teamWork(token: string, projectId: string, name: string, amount: string) {
  const team = await client(app, token).post('/teams', { name });
  expect(team.status, JSON.stringify(team.body)).toBe(201);
  const a = await client(app, token).post('/assignments', { teamId: team.body.id, projectId, unit: 'fixed', rate: null });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  const w = await post(token, '/work-measurements', { assignmentId: a.body.id, date: '2026-12-08', amount });
  expect(w.status, JSON.stringify(w.body)).toBe(201);
  return team.body.id as string;
}

describe('10A Company expenses: daily fuel recorded once', () => {
  let hs: Co;
  let cats: Record<string, string>;
  let plot: ProjectDetail;

  beforeAll(async () => {
    hs = await createCompany(app, platform, { name: 'Home Solution P4a', email: 'owner@hs-p4a.test' });
    cats = await categories(hs.token);
    plot = await project(hs.token, 'Plot # 50');
  });

  it('seeds the requirement categories', () => {
    for (const name of ['Office rent', 'Utilities', 'Communication', 'Fuel / transport', 'Office / marketing', 'Daily expenses', 'Miscellaneous']) expect(cats[name]).toBeTruthy();
  });

  it('reduces the company account once, appears in company expenses and not in any project', async () => {
    const before = await cash(hs.token);
    const key = newKey();
    const body = { categoryId: cats['Fuel / transport'], amount: '5000', description: 'Daily fuel expense' };
    const first = await expense(hs.token, body, key);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const e = first.body as Expense;
    expect(e).toMatchObject({ number: 'EXP-0001', amount: '5000.00', allocation: 'company', project: null, method: 'cash' });
    expect(e.enteredBy.name).toContain('Owner');
    const replay = await expense(hs.token, body, key);
    expect(replay.status).toBe(200);
    expect(replay.body.id).toBe(e.id);
    expect(Number(before) - Number(await cash(hs.token))).toBe(5000);

    const list = (await client(app, hs.token).get('/expenses?allocation=company')).body as { items: Expense[]; totalAmount: string };
    expect(list.items).toHaveLength(1);
    expect(list.totalAmount).toBe('5000.00');
    const f = await fin(hs.token, plot.id);
    expect(f.totalCost).toBe('0.00');
    expect(f.otherPaid).toBe('0.00');
    const ov = await report(hs.token, 'overheads', 'from=2026-12-01&to=2026-12-31');
    expect(ov.rows).toEqual([{ category: 'Fuel / transport', incurred: '5000.00', paid: '5000.00', unpaid: '0.00' }]);
  });

  it('records a project-specific cost in that project instead of overhead', async () => {
    const res = await expense(hs.token, { categoryId: cats['Fuel / transport'], amount: '3000', description: 'Generator fuel for site', allocation: 'project', projectId: plot.id });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const f = await fin(hs.token, plot.id);
    expect(f).toMatchObject({ otherCost: '3000.00', otherPaid: '3000.00' });
    const ov = await report(hs.token, 'overheads', 'from=2026-12-01&to=2026-12-31');
    expect(ov.totals?.incurred).toBe('5000.00');
    // A project expense needs its project, and a company expense must not name one.
    expect((await expense(hs.token, { categoryId: cats['Fuel / transport'], amount: '10', allocation: 'project' })).status).toBe(400);
    expect((await expense(hs.token, { categoryId: cats['Fuel / transport'], amount: '10', projectId: plot.id })).status).toBe(400);
  });

  it('corrects an expense by reversal and prints a voucher', async () => {
    const before = await cash(hs.token);
    const e = (await expense(hs.token, { categoryId: cats['Daily expenses'], amount: '1200', description: 'Refreshments' })).body as Expense;
    const rev = await post(hs.token, `/expenses/${e.id}/reverse`, { reason: 'Entered twice' });
    expect(rev.status, JSON.stringify(rev.body)).toBe(201);
    expect(rev.body.status).toBe('reversed');
    expect(await cash(hs.token)).toBe(before);
    const html = (await client(app, hs.token).get(`/expenses/${e.id}/document?format=html`)).text;
    expect(html).toContain('Expense voucher');
    expect(html).toContain(e.number);
    expect(html).toContain('Home Solution P4a');
  });
});

describe('10B Salary records: one per employee per month, partial then settled', () => {
  let hs: Co;
  const staff: Record<string, Employee> = {};

  beforeAll(async () => {
    hs = await createCompany(app, platform, { name: 'Home Solution P4b', email: 'owner@hs-p4b.test' });
    for (const [designation, salary] of [['Manager', '80000'], ['Site supervisor', '50000'], ['Accountant', '45000'], ['Office assistant', '30000'], ['Driver', '35000']] as const) {
      const res = await client(app, hs.token).post('/employees', { name: `${designation} name`, designation, monthlySalary: salary, effectiveMonth: '2026-11-01', joiningDate: '2026-01-15' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      staff[designation] = res.body;
    }
  });

  const recordOf = (m: SalaryMonth, designation: string) => m.records.find((r) => r.employee.id === staff[designation]!.id && r.status === 'posted')!;
  const pay = (obligationId: string, amount: string, key = newKey()) => post(hs.token, '/salary-payments', { obligationId, amount, date: '2026-11-30', method: 'cash' }, key);

  it('generates one record per active employee, and never a second one', async () => {
    expect(staff['Manager']!.code).toBe('EMP-001');
    const gen = await post(hs.token, '/salaries/generate', { month: '2026-11-01' });
    expect(gen.status, JSON.stringify(gen.body)).toBe(201);
    expect(gen.body.created).toBe(5);
    expect(gen.body.totals.amount).toBe('240000.00');
    const again = await post(hs.token, '/salaries/generate', { month: '2026-11-01' });
    expect(again.body.created).toBe(0);
    expect(again.body.records).toHaveLength(5);
    expect((await post(hs.token, '/salaries/generate', { month: '2026-11-15' })).status).toBe(400);
  });

  it('records the example: Rs. 180,000 paid, Rs. 60,000 due, paid salary is not a second expense', async () => {
    let m = (await client(app, hs.token).get('/salaries?month=2026-11-01')).body as SalaryMonth;
    const key = newKey();
    expect((await pay(recordOf(m, 'Manager').id, '80000', key)).status).toBe(201);
    expect((await pay(recordOf(m, 'Manager').id, '80000', key)).status).toBe(200); // retried click
    expect((await pay(recordOf(m, 'Site supervisor').id, '50000')).status).toBe(201);
    expect((await pay(recordOf(m, 'Office assistant').id, '15000')).status).toBe(201);
    expect((await pay(recordOf(m, 'Driver').id, '35000')).status).toBe(201);
    expect((await pay(recordOf(m, 'Office assistant').id, '15000.01')).status).toBe(400);

    m = (await client(app, hs.token).get('/salaries?month=2026-11-01')).body as SalaryMonth;
    expect(m.totals).toEqual({ amount: '240000.00', paid: '180000.00', due: '60000.00' });
    expect(recordOf(m, 'Manager').salaryStatus).toBe('paid');
    expect(recordOf(m, 'Accountant').salaryStatus).toBe('unpaid');
    expect(recordOf(m, 'Office assistant')).toMatchObject({ salaryStatus: 'partial', paid: '15000.00', due: '15000.00' });

    const sal = await report(hs.token, 'salaries', 'month=2026-11-01');
    expect(sal.totals).toMatchObject({ salary: '240000.00', paid: '180000.00', due: '60000.00' });
  });

  it('gives the monthly operating example: Rs. 425,000 incurred, Rs. 365,000 cash outflow', async () => {
    const cats = await categories(hs.token);
    for (const [cat, amount] of [['Office rent', '80000'], ['Fuel / transport', '35000'], ['Utilities', '25000'], ['Daily expenses', '20000'], ['Office / marketing', '15000'], ['Miscellaneous', '10000']] as const) {
      expect((await expense(hs.token, { categoryId: cats[cat], amount, date: '2026-11-20' })).status).toBe(201);
    }
    const ov = await report(hs.token, 'overheads', 'month=2026-11-01');
    expect(summary(ov, 'Total incurred')).toBe('425000.00');
    expect(summary(ov, 'Cash outflow')).toBe('365000.00');
    expect(summary(ov, 'Salary unpaid')).toBe('60000.00');
    const ie = await report(hs.token, 'income-expenditure', 'from=2026-11-01&to=2026-11-30');
    expect(ie.rows[0]).toMatchObject({ salary: '180000.00', expense: '185000.00', totalOut: '365000.00', overhead: '425000.00' });
  });

  it('settles the partial salary later without duplication', async () => {
    let m = (await client(app, hs.token).get('/salaries?month=2026-11-01')).body as SalaryMonth;
    const settle = (await pay(recordOf(m, 'Office assistant').id, '15000')).body as SalaryPayment;
    expect(settle.number).toMatch(/^SAL-\d{4}$/);
    m = (await client(app, hs.token).get('/salaries?month=2026-11-01')).body as SalaryMonth;
    expect(recordOf(m, 'Office assistant')).toMatchObject({ salaryStatus: 'paid', paid: '30000.00', due: '0.00' });
    expect(m.totals).toEqual({ amount: '240000.00', paid: '195000.00', due: '45000.00' });
    const ie = await report(hs.token, 'income-expenditure', 'from=2026-11-01&to=2026-11-30');
    expect(ie.rows[0]!.overhead).toBe('425000.00');
    const emp = (await client(app, hs.token).get(`/employees/${staff['Accountant']!.id}`)).body as Employee;
    expect(emp.due).toBe('45000.00');
  });

  it('applies a salary change from its effective month, and refuses to reverse a paid record', async () => {
    const change = await client(app, hs.token).post(`/employees/${staff['Driver']!.id}/salary`, { effectiveMonth: '2026-12-01', amount: '38000' });
    expect(change.status, JSON.stringify(change.body)).toBe(201);
    // Inactive staff get no new record.
    await client(app, hs.token).patch(`/employees/${staff['Office assistant']!.id}`, { status: 'inactive' });
    const dec = (await post(hs.token, '/salaries/generate', { month: '2026-12-01' })).body as SalaryMonth & { created: number };
    expect(dec.created).toBe(4);
    expect(recordOf(dec, 'Driver').amount).toBe('38000.00');
    const nov = (await client(app, hs.token).get('/salaries?month=2026-11-01')).body as SalaryMonth;
    expect(recordOf(nov, 'Driver').amount).toBe('35000.00');

    expect((await post(hs.token, `/salaries/${recordOf(nov, 'Manager').id}/reverse`, { reason: 'test' })).status).toBe(409);
    const undo = await post(hs.token, `/salaries/${recordOf(dec, 'Accountant').id}/reverse`, { reason: 'Generated by mistake' });
    expect(undo.status, JSON.stringify(undo.body)).toBe(201);
    const regen = (await post(hs.token, '/salaries/generate', { month: '2026-12-01' })).body as { created: number };
    expect(regen.created).toBe(1);
  });
});

describe('11A Company account: every form updates the same ledger exactly once', () => {
  let hs: Co;
  let plot50: ProjectDetail;

  beforeAll(async () => {
    hs = await createCompany(app, platform, { name: 'Home Solution P4c', email: 'owner@hs-p4c.test' });
    plot50 = await project(hs.token, 'Plot # 50');
  });

  it('opening 1,000,000 + receipts 1,250,000 − supplier 550,000 − team 300,000 − expenses 100,000 = 1,300,000', async () => {
    const acc = ((await client(app, hs.token).get('/accounts')).body as { id: string }[])[0]!;
    expect((await post(hs.token, `/accounts/${acc.id}/opening-balance`, { amount: '1000000', date: '2026-12-01' })).status).toBe(201);
    const rk = newKey();
    expect((await post(hs.token, '/receipts', { projectId: plot50.id, date: '2026-12-02', amount: '1250000', method: 'transfer' }, rk)).status).toBe(201);
    expect((await post(hs.token, '/receipts', { projectId: plot50.id, date: '2026-12-02', amount: '1250000', method: 'transfer' }, rk)).status).toBe(200);

    const sup = await client(app, hs.token).post('/suppliers', { name: 'Punjab Building Materials' });
    const cement = ((await client(app, hs.token).get('/materials')).body as { id: string; name: string }[]).find((m) => m.name === 'Cement')!;
    const pk = newKey();
    const purchase = { supplierId: sup.body.id, projectId: plot50.id, date: '2026-12-03', method: 'cash', lines: [{ materialId: cement.id, unit: 'bag', qty: '392.857', unitRate: '1400' }], deliveryCharge: '0.20', paidNow: '550000' };
    const pr = await post(hs.token, '/purchases', purchase, pk);
    expect(pr.status, JSON.stringify(pr.body)).toBe(201);
    expect(pr.body.total).toBe('550000.00');
    expect((await post(hs.token, '/purchases', purchase, pk)).status).toBe(200);

    const teamId = await teamWork(hs.token, plot50.id, 'Grey structure team', '300000');
    const tk = newKey();
    const teamPay = { teamId, projectId: plot50.id, date: '2026-12-04', amount: '300000', method: 'cash' };
    expect((await post(hs.token, '/team-payments', teamPay, tk)).status).toBe(201);
    expect((await post(hs.token, '/team-payments', teamPay, tk)).status).toBe(200);

    const cats = await categories(hs.token);
    const ek = newKey();
    const exp = { categoryId: cats['Miscellaneous'], amount: '100000', date: '2026-12-05', allocation: 'project', projectId: plot50.id, description: 'Site water and electricity connection' };
    expect((await expense(hs.token, exp, ek)).status).toBe(201);
    expect((await expense(hs.token, exp, ek)).status).toBe(200);

    expect(await cash(hs.token)).toBe('1300000.00');
    const ledger = await report(hs.token, 'cash-ledger', 'from=2026-12-01&to=2026-12-31');
    expect(summary(ledger, 'Opening balance')).toBe('1000000.00');
    expect(summary(ledger, 'Client receipt')).toBe('1250000.00');
    expect(summary(ledger, 'Material purchase')).toBe('-550000.00');
    expect(summary(ledger, 'Team payment')).toBe('-300000.00');
    expect(summary(ledger, 'Company expense')).toBe('-100000.00');
    expect(summary(ledger, 'Closing balance')).toBe('1300000.00');
    expect(ledger.rows).toHaveLength(4);
  });

  it('records owner funding and withdrawals against owner equity, never as sales income', async () => {
    const dep = await post(hs.token, '/owner-transactions', { kind: 'deposit', date: '2026-12-06', amount: '200000', method: 'transfer', description: 'Owner funding' });
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    expect(dep.body.number).toBe('OWN-0001');
    expect((await post(hs.token, '/owner-transactions', { kind: 'withdrawal', date: '2026-12-07', amount: '50000', method: 'cash' })).status).toBe(201);
    expect(await cash(hs.token)).toBe('1450000.00');
    const dash = (await client(app, hs.token).get('/dashboard/company?from=2026-12-01&to=2026-12-31')).body as CompanyDashboard;
    expect(dash.clientReceipts).toBe('1250000.00');
    expect(dash.cashBalance).toBe('1450000.00');
    const ie = await report(hs.token, 'income-expenditure', 'from=2026-12-01&to=2026-12-31');
    expect(ie.rows[0]).toMatchObject({ receipts: '1250000.00', owner: '150000.00' });
    const rev = await post(hs.token, `/owner-transactions/${dep.body.id}/reverse`, { reason: 'Recorded in wrong account' });
    expect(rev.status).toBe(201);
    expect(await cash(hs.token)).toBe('1250000.00');
  });

  it('12B shows Plot # 50 payments separately from costs: paid out 950,000, net cash flow 300,000', async () => {
    const f = await fin(hs.token, plot50.id);
    expect(f).toMatchObject({
      contractValue: '5000000.00',
      clientReceipts: '1250000.00',
      remainingBalance: '3750000.00',
      materialPaid: '550000.00',
      teamPaid: '300000.00',
      otherPaid: '100000.00',
      totalPaidOut: '950000.00',
      netCashFlow: '300000.00',
    });
  });
});

describe('11B Project profitability: completed-project contribution', () => {
  let hs: Co;
  let done: ProjectDetail;
  let active: ProjectDetail;

  beforeAll(async () => {
    hs = await createCompany(app, platform, { name: 'Home Solution P4d', email: 'owner@hs-p4d.test' });
    done = await project(hs.token, 'Completed plot', '1400000');
    active = await project(hs.token, 'Active plot', '3000000');
    for (const [name, amount] of [['Steel fixing team', '80000'], ['Shuttering team', '120000'], ['Brickwork team', '200000'], ['Excavation team', '50000'], ['Electrical / plumbing team', '150000']] as const) {
      await teamWork(hs.token, done.id, name, amount);
    }
    const cats = await categories(hs.token);
    await expense(hs.token, { categoryId: cats['Miscellaneous'], amount: '300000', allocation: 'project', projectId: done.id, description: 'Other direct costs' });
    await teamWork(hs.token, active.id, 'Active team', '400000');
    expect((await client(app, hs.token).patch(`/projects/${done.id}`, { status: 'completed' })).status).toBe(200);
  });

  it('verifies Rs. 500,000 contribution and a 35.71% margin', async () => {
    const r = await report(hs.token, 'contribution');
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ contract: '1400000.00', team: '600000.00', other: '300000.00', costs: '900000.00', contribution: '500000.00', margin: '35.71' });
    expect(summary(r, 'Contribution margin')).toBe('35.71');
  });

  it('does not present an inflated profit for an active project', async () => {
    const detail = await report(hs.token, 'project-costs', `projectId=${active.id}`);
    expect(detail.summary.map((s) => s.label)).not.toContain('Contribution before overhead');
    expect(summary(detail, 'Contract balance')).toBe('2600000.00');
    expect(detail.notes.join(' ')).toContain('not profit');
    const all = await report(hs.token, 'project-costs');
    expect(all.rows.map((r) => r.name).sort()).toEqual(['Active plot', 'Completed plot']);
    expect(all.totals?.total).toBe('1300000.00');
  });
});

describe('12A/12B Dashboards, documents and exports', () => {
  let hs: Co;
  let older: ProjectDetail;

  beforeAll(async () => {
    hs = await createCompany(app, platform, { name: 'Home Solution P4e', email: 'owner@hs-p4e.test' });
    older = await project(hs.token, 'Plot # 44');
    await post(hs.token, '/receipts', { projectId: older.id, date: '2026-11-15', amount: '400000', method: 'cash' });
    await post(hs.token, '/receipts', { projectId: older.id, date: '2026-12-02', amount: '250000', method: 'cash' });
    const cats = await categories(hs.token);
    await expense(hs.token, { categoryId: cats['Office rent'], amount: '80000', date: '2026-12-01' });
  });

  it('shows a new project at the top of recent projects', async () => {
    const fresh = await project(hs.token, 'Plot # 90');
    const recent = (await client(app, hs.token).get('/projects?recent=5')).body.items as { id: string }[];
    expect(recent[0]!.id).toBe(fresh.id);
  });

  it('applies date filters to financial totals, matching the ledger', async () => {
    const dec = (await client(app, hs.token).get('/dashboard/company?from=2026-12-01&to=2026-12-31')).body as CompanyDashboard;
    expect(dec).toMatchObject({ from: '2026-12-01', to: '2026-12-31', clientReceipts: '250000.00', overhead: '80000.00', moneyIn: '250000.00', moneyOut: '80000.00', activeProjects: 2 });
    const nov = (await client(app, hs.token).get('/dashboard/company?from=2026-11-01&to=2026-11-30')).body as CompanyDashboard;
    expect(nov).toMatchObject({ clientReceipts: '400000.00', overhead: '0.00' });
    const ledger = await report(hs.token, 'cash-ledger', 'from=2026-12-01&to=2026-12-31');
    expect(ledger.totals).toMatchObject({ in: dec.moneyIn, out: dec.moneyOut });
    expect(dec.totalContractValue).toBe('10000000.00');
  });

  it('generates a customer statement without internal costs and a project cost report, both with the company brand', async () => {
    await teamWork(hs.token, older.id, 'Secret rate team', '123456');
    const customerId = (await client(app, hs.token).get(`/projects/${older.id}`)).body.customerId as string;
    const statement = (await client(app, hs.token).get(`/customers/${customerId}/statement/document?format=html&projectId=${older.id}`)).text;
    expect(statement).toContain('Home Solution P4e');
    expect(statement).not.toContain('Secret rate team');
    expect(statement).not.toContain('123,456');
    const costs = await client(app, hs.token).get(`/reports/project-costs?projectId=${older.id}&format=html`);
    expect(costs.status).toBe(200);
    expect(costs.text).toContain('Home Solution P4e');
    expect(costs.text).toContain('Project cost report');
    expect(costs.text).toContain('Secret rate team');
  });

  it('exports Excel and CSV for users who may export, with spreadsheet formulas neutralised', async () => {
    const cats = await categories(hs.token);
    await expense(hs.token, { categoryId: cats['Daily expenses'], amount: '500', description: '=HYPERLINK("x")' });
    const xlsx = await client(app, hs.token).get('/reports/cash-ledger?format=xlsx');
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    const csv = await client(app, hs.token).get('/reports/cash-ledger?format=csv');
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('Money in');
    expect(csv.text).not.toMatch(/,=HYPERLINK/);
  });

  it('limits dashboards, reports and salaries by role and module', async () => {
    const entry = await addEmployee(app, hs.token, 'data_entry', 'entry@hs-p4e.test');
    const accountant = await addEmployee(app, hs.token, 'accountant', 'accounts@hs-p4e.test');
    const site = await addEmployee(app, hs.token, 'site_manager', 'site@hs-p4e.test');
    const cats = await categories(hs.token);
    expect((await expense(entry.token, { categoryId: cats['Daily expenses'], amount: '700' })).status).toBe(201);
    expect((await client(app, entry.token).get('/dashboard/company')).status).toBe(403);
    expect((await client(app, entry.token).get('/reports/cash-ledger')).status).toBe(403);
    expect((await client(app, entry.token).get('/employees')).status).toBe(403);
    expect((await client(app, entry.token).get('/reports/cash-ledger?format=csv')).status).toBe(403);
    expect((await client(app, site.token).get('/reports/overheads')).status).toBe(403);
    expect((await client(app, site.token).get('/reports/project-costs')).body.rows).toEqual([]);
    expect((await client(app, accountant.token).get('/reports/overheads?format=xlsx')).status).toBe(200);
    expect((await client(app, accountant.token).post('/salaries/generate', { month: '2026-12-01' }, newKey())).status).toBe(201);
    const allowed = (await client(app, entry.token).get('/reports')).status;
    expect(allowed).toBe(403);

    const small = await createCompany(app, platform, { name: 'Small P4', email: 'owner@small-p4.test', modules: ['projects', 'sales', 'finance'] });
    expect((await client(app, small.token).get('/expenses')).status).toBe(404);
    expect((await client(app, small.token).get('/reports/overheads')).status).toBe(404);
    expect((await client(app, small.token).get('/reports/cash-ledger')).status).toBe(200);
  });

  it('keeps one company’s expenses and salaries invisible to another', async () => {
    const other = await createCompany(app, platform, { name: 'MZS P4', email: 'owner@mzs-p4.test' });
    const mine = (await client(app, hs.token).get('/expenses')).body.items as Expense[];
    expect((await client(app, other.token).get(`/expenses/${mine[0]!.id}`)).status).toBe(404);
    expect((await client(app, other.token).get('/expenses')).body.items).toEqual([]);
  });
});
