/**
 * Phase 1 gate: multi-company foundation, branding, roles and module access,
 * plus the ledger core. Each test maps to a developer test in the requirements.
 */
import type { INestApplication } from '@nestjs/common';
import type { Me, PlatformCompany, Role } from '@seds/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_URL, OWNER_URL, PLATFORM_URL } from './env';
import { client, createTestApp, login, loginPlatform } from './harness';

let app: INestApplication;
let platformToken: string;
let hs: PlatformCompany;
let mzs: PlatformCompany;
let hsOwner: string;
let mzsOwner: string;

const HS_OWNER = { name: 'Home Solution Owner', email: 'owner@homesolution.test', password: 'hs-owner-password-1' };
const MZS_OWNER = { name: 'MZS Owner', email: 'owner@mzs.test', password: 'mzs-owner-password-1' };
// A tiny valid PNG (1x1 pixel).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

let keySeq = 0;
const key = () => `test-key-${Date.now()}-${++keySeq}`;

beforeAll(async () => {
  app = await createTestApp();
  platformToken = (await loginPlatform(app)).accessToken;
  const p = client(app, platformToken);

  const a = await p.post('/platform/companies', {
    name: 'Home Solution',
    address: 'Lahore',
    phones: ['0300-0000000'],
    email: 'info@homesolution.test',
    modules: ['projects', 'sales', 'teams', 'purchasing', 'transfers', 'expenses', 'finance', 'documents'],
    admin: HS_OWNER,
  });
  expect(a.status).toBe(201);
  hs = a.body;

  // MZS module set from the requirements' example: projects, quotations/contracts, team payments.
  const b = await p.post('/platform/companies', { name: 'MZS', modules: ['projects', 'sales', 'teams'], admin: MZS_OWNER });
  expect(b.status).toBe(201);
  mzs = b.body;

  hsOwner = (await login(app, HS_OWNER.email, HS_OWNER.password)).accessToken;
  mzsOwner = (await login(app, MZS_OWNER.email, MZS_OWNER.password)).accessToken;
});

afterAll(async () => {
  await app?.close();
});

describe('01 SEDS administration and licensing', () => {
  it('generates company IDs and seeds the first company administrator', () => {
    expect(hs.code).toMatch(/^SEDS-\d{3}$/);
    expect(mzs.code).not.toBe(hs.code);
    expect(hs.admins.map((x) => x.email)).toEqual([HS_OWNER.email]);
    expect(mzs.modules.sort()).toEqual(['projects', 'sales', 'teams']);
  });

  it('MZS cannot retrieve Home Solution records, even by direct URL', async () => {
    const hsMe = (await client(app, hsOwner).get('/me')).body as Me;
    // A Home Solution user's id, requested by MZS's owner:
    const res = await client(app, mzsOwner).get(`/users/${hsMe.user.id}`);
    expect(res.status).toBe(404);
    // Listing shows only MZS users.
    const list = await client(app, mzsOwner).get('/users');
    expect(list.status).toBe(200);
    expect(list.body.map((u: { email: string }) => u.email)).toEqual([MZS_OWNER.email]);
  });

  it('MZS cannot read a Home Solution ledger entry, even with finance enabled', async () => {
    const accounts = await client(app, hsOwner).get('/accounts');
    const acc = accounts.body[0];
    const posted = await client(app, hsOwner).post(`/accounts/${acc.id}/opening-balance`, { amount: '250000', date: '2026-12-01' }, key());
    expect(posted.status).toBe(201);
    const entryId = posted.body.id;

    await client(app, platformToken).put(`/platform/companies/${mzs.id}/modules`, { modules: ['projects', 'sales', 'teams', 'finance'] });
    try {
      expect((await client(app, mzsOwner).get(`/entries/${entryId}`)).status).toBe(404);
      const mzsAccounts = await client(app, mzsOwner).get('/accounts');
      expect(mzsAccounts.status).toBe(200);
      expect(mzsAccounts.body.every((x: { balance: string }) => x.balance === '0.00')).toBe(true);
      // Reversing another company's entry is equally invisible.
      expect((await client(app, mzsOwner).post(`/entries/${entryId}/reverse`, { reason: 'probe' }, key())).status).toBe(404);
    } finally {
      await client(app, platformToken).put(`/platform/companies/${mzs.id}/modules`, { modules: ['projects', 'sales', 'teams'] });
      const back = await client(app, hsOwner).post(`/entries/${entryId}/reverse`, { reason: 'test cleanup' }, key());
      expect(back.status).toBe(201);
    }
  });

  it('the database itself hides other companies from the API role', async () => {
    const c = new pg.Client({ connectionString: APP_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(`select set_config('app.company_id', $1, true)`, [mzs.id]);
      const lines = await c.query('select * from journal_line');
      expect(lines.rowCount).toBe(0);
      const companies = await c.query('select id from company');
      expect(companies.rows.map((r) => r.id)).toEqual([mzs.id]);
      // Writing a row for another company is refused by the policy.
      await expect(
        c.query(`insert into role (company_id, name) values ($1, 'Injected')`, [hs.id]),
      ).rejects.toThrow(/row-level security/);
      await c.query('ROLLBACK');

      // With no company set, tenant tables are empty.
      const none = await c.query('select count(*)::int as n from ledger_account');
      expect(none.rows[0].n).toBe(0);
    } finally {
      await c.end();
    }
  });

  it('a disabled module is not callable through the server', async () => {
    const res = await client(app, mzsOwner).get('/accounts');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('module_disabled');
    const me = (await client(app, mzsOwner).get('/me')).body as Me;
    expect(me.modules).not.toContain('finance');
  });

  it('suspension blocks access and preserves records', async () => {
    const p = client(app, platformToken);
    const mzsSession = await login(app, MZS_OWNER.email, MZS_OWNER.password);
    expect((await p.patch(`/platform/companies/${mzs.id}`, { status: 'suspended' })).status).toBe(200);

    const blocked = await client(app, mzsOwner).get('/company/profile');
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('company_suspended');
    const relogin = await client(app).post('/auth/login', { identifier: MZS_OWNER.email, password: MZS_OWNER.password });
    expect(relogin.status).toBe(403);
    expect(relogin.body.code).toBe('company_suspended');
    // Open sessions end.
    expect((await client(app).post('/auth/refresh', { refreshToken: mzsSession.refreshToken })).status).toBe(401);

    expect((await p.patch(`/platform/companies/${mzs.id}`, { status: 'active' })).status).toBe(200);
    const after = await client(app, mzsOwner).get('/users');
    expect(after.status).toBe(200);
    expect(after.body).toHaveLength(1);
  });

  it('SEDS manages licences without access to company financial data', async () => {
    // The platform admin holds no company, so tenant routes refuse it.
    expect((await client(app, platformToken).get('/accounts')).status).toBe(403);
    expect((await client(app, platformToken).get('/users')).status).toBe(403);
    // And the platform database role has no grant on business tables at all.
    const c = new pg.Client({ connectionString: PLATFORM_URL });
    await c.connect();
    try {
      await expect(c.query('select * from journal_line')).rejects.toThrow(/permission denied/);
      await expect(c.query('select * from money_account')).rejects.toThrow(/permission denied/);
      await expect(c.query('select * from audit_event')).rejects.toThrow(/permission denied/);
    } finally {
      await c.end();
    }
  });

  it('company users cannot use the SEDS console', async () => {
    expect((await client(app, hsOwner).get('/platform/companies')).status).toBe(403);
    expect((await client(app).get('/platform/companies')).status).toBe(401);
  });
});

describe('02 Company branding and user access', () => {
  let dataEntry: { token: string; id: string };

  it('each company sees only its own branding', async () => {
    const upload = await request(app.getHttpServer())
      .post(`/api/v1/platform/companies/${hs.id}/logo`)
      .set('authorization', `Bearer ${platformToken}`)
      .attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' });
    expect(upload.status).toBe(200);
    expect(upload.body.logoUrl).toBeTruthy();

    const hsMe = (await client(app, hsOwner).get('/me')).body as Me;
    const mzsMe = (await client(app, mzsOwner).get('/me')).body as Me;
    expect(hsMe.company?.name).toBe('Home Solution');
    expect(mzsMe.company?.name).toBe('MZS');
    expect(mzsMe.company?.logoUrl).toBeNull();

    const logo = await request(app.getHttpServer()).get(hsMe.company!.logoUrl!);
    expect(logo.status).toBe(200);
    expect(logo.headers['content-type']).toBe('image/png');
    // A tampered link is refused.
    const tampered = await request(app.getHttpServer()).get(hsMe.company!.logoUrl!.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A')));
    expect(tampered.status).toBe(404);
  });

  it('the company administrator maintains the profile and logo', async () => {
    const res = await client(app, hsOwner).patch('/company/profile', {
      address: 'Office 1, Lahore',
      phones: ['0300-1111111', '042-1234567'],
      bankDetails: 'Bank: Example, IBAN PK00TEST',
      documentFooter: 'Thank you for your business',
    });
    expect(res.status).toBe(200);
    expect(res.body.phones).toEqual(['0300-1111111', '042-1234567']);
    const logo = await request(app.getHttpServer())
      .post('/api/v1/company/logo')
      .set('authorization', `Bearer ${hsOwner}`)
      .attach('file', Buffer.from('<svg/>'), { filename: 'x.svg', contentType: 'image/svg+xml' });
    expect(logo.status).toBe(400);
  });

  it('sets the company brand colour, which reaches every member through /me', async () => {
    const c = client(app, hsOwner);
    expect((await c.patch('/company/profile', { brandColor: 'blue' })).status).toBe(400);
    const res = await c.patch('/company/profile', { brandColor: '#0D9488' });
    expect(res.status).toBe(200);
    expect(res.body.brandColor).toBe('#0d9488');
    expect(((await c.get('/me')).body as Me).company!.brandColor).toBe('#0d9488');
    expect((await c.patch('/company/profile', { brandColor: null })).body.brandColor).toBeNull();
  });

  it('creates a data-entry employee who cannot see profit, manage users or reverse entries', async () => {
    const roles = (await client(app, hsOwner).get('/roles')).body as Role[];
    expect(roles.map((r) => r.name)).toEqual(['Owner', 'Accountant', 'Site manager', 'Data entry']);
    const deRole = roles.find((r) => r.systemKey === 'data_entry')!;

    const created = await client(app, hsOwner).post('/users', {
      name: 'Data Clerk',
      phone: '0300-5555555',
      password: 'data-entry-pass-1',
      roleId: deRole.id,
    });
    expect(created.status).toBe(201);
    const session = await login(app, '0300-5555555', 'data-entry-pass-1');
    dataEntry = { token: session.accessToken, id: created.body.id };

    const me = (await client(app, dataEntry.token).get('/me')).body as Me;
    expect(me.role?.name).toBe('Data entry');
    const keys = me.grants.map((g) => g.key);
    expect(keys).toContain('expense.create');
    expect(keys).not.toContain('dashboard.company');

    const c = client(app, dataEntry.token);
    expect((await c.get('/users')).status).toBe(403);
    expect((await c.get('/roles')).status).toBe(403);
    expect((await c.get('/accounts')).status).toBe(403);
    expect((await c.patch('/company/profile', { address: 'x' })).status).toBe(403);
    // Can read the company identity needed on screen.
    expect((await c.get('/company/profile')).status).toBe(200);
  });

  it('a data-entry user cannot reverse a posted transaction', async () => {
    const acc = (await client(app, hsOwner).get('/accounts')).body[0];
    const posted = await client(app, hsOwner).post(`/accounts/${acc.id}/opening-balance`, { amount: '5000', date: '2026-12-02' }, key());
    expect(posted.status).toBe(201);
    const res = await client(app, dataEntry.token).post(`/entries/${posted.body.id}/reverse`, { reason: 'try' }, key());
    expect(res.status).toBe(403);
    expect((await client(app, hsOwner).post(`/entries/${posted.body.id}/reverse`, { reason: 'cleanup' }, key())).status).toBe(201);
  });

  it('deactivating a user ends their access immediately', async () => {
    const res = await client(app, hsOwner).patch(`/users/${dataEntry.id}`, { status: 'inactive' });
    expect(res.status).toBe(200);
    expect((await client(app, dataEntry.token).get('/company/profile')).status).toBe(403);
    expect((await client(app).post('/auth/login', { identifier: '0300-5555555', password: 'data-entry-pass-1' })).status).toBe(403);
  });

  it('keeps at least one owner and protects the Owner role', async () => {
    const me = (await client(app, hsOwner).get('/me')).body as Me;
    expect((await client(app, hsOwner).patch(`/users/${me.user.id}`, { status: 'inactive' })).status).toBe(409);
    const roles = (await client(app, hsOwner).get('/roles')).body as Role[];
    const owner = roles.find((r) => r.systemKey === 'owner')!;
    expect((await client(app, hsOwner).patch(`/roles/${owner.id}`, { name: 'Owner', grants: [] })).status).toBe(409);
  });

  it('custom roles validate project scope', async () => {
    const bad = await client(app, hsOwner).post('/roles', { name: 'Bad', grants: [{ key: 'user.manage', projectScoped: true }] });
    expect(bad.status).toBe(400);
    const good = await client(app, hsOwner).post('/roles', {
      name: 'Site clerk',
      grants: [
        { key: 'purchase.create', projectScoped: true },
        { key: 'party.read_minimal', projectScoped: false },
      ],
    });
    expect(good.status).toBe(201);
    expect(good.body.grants).toHaveLength(2);
  });

  it('a person can belong to two companies and switch between them', async () => {
    const mzsRoles = (await client(app, mzsOwner).get('/roles')).body as Role[];
    const acc = mzsRoles.find((r) => r.systemKey === 'accountant')!;
    const added = await client(app, mzsOwner).post('/users', { name: 'ignored', email: HS_OWNER.email, roleId: acc.id });
    expect(added.status).toBe(201);

    const session = await login(app, HS_OWNER.email, HS_OWNER.password);
    expect(session.me.company?.companyId).toBe(hs.id);
    const switched = await client(app, session.accessToken).post('/auth/switch-company', { companyId: mzs.id, refreshToken: session.refreshToken });
    expect(switched.status).toBe(200);
    expect(switched.body.me.company.name).toBe('MZS');
    expect(switched.body.me.role.name).toBe('Accountant');
    const users = await client(app, switched.body.accessToken).get('/users');
    expect(users.status).toBe(403); // Accountant cannot manage users
  });
});

describe('Ledger core', () => {
  let accountId: string;

  beforeAll(async () => {
    accountId = (await client(app, hsOwner).get('/accounts')).body[0].id;
  });

  it('posts the opening balance once, even when submitted twice', async () => {
    const k = key();
    const first = await client(app, hsOwner).post(`/accounts/${accountId}/opening-balance`, { amount: '1000000', date: '2026-12-01' }, k);
    const second = await client(app, hsOwner).post(`/accounts/${accountId}/opening-balance`, { amount: '1000000', date: '2026-12-01' }, k);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(first.body.number).toMatch(/^JE-\d{5}$/);
    expect(first.body.lines).toHaveLength(2);

    const accounts = (await client(app, hsOwner).get('/accounts')).body;
    expect(accounts[0].balance).toBe('1000000.00');
    expect(accounts[0].openingBalance).toBe('1000000.00');
  });

  it('a correction is a reversal; the original stays and cannot be reversed twice', async () => {
    // A second opening balance is refused while one is in place.
    const dup = await client(app, hsOwner).post(`/accounts/${accountId}/opening-balance`, { amount: '5', date: '2026-12-01' }, key());
    expect(dup.status).toBe(409);

    const entryId = (await client(app, hsOwner).get('/accounts')).body[0].openingEntryId as string;
    expect(entryId).toBeTruthy();

    // Four simultaneous clicks with the same key post one reversal.
    const k = key();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => client(app, hsOwner).post(`/entries/${entryId}/reverse`, { reason: 'Wrong amount' }, k)),
    );
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    const reversal = results.find((r) => r.status === 201)!.body;
    expect(reversal.reversesId).toBe(entryId);
    expect(reversal.lines.map((l: { debit: string }) => l.debit).sort()).toEqual(['0.00', '1000000.00']);

    const original = (await client(app, hsOwner).get(`/entries/${entryId}`)).body;
    expect(original.reversedById).toBe(reversal.id);
    expect((await client(app, hsOwner).get('/accounts')).body[0].balance).toBe('0.00');

    const again = await client(app, hsOwner).post(`/entries/${entryId}/reverse`, { reason: 'again' }, key());
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('already_reversed');
    const ofReversal = await client(app, hsOwner).post(`/entries/${reversal.id}/reverse`, { reason: 'again' }, key());
    expect(ofReversal.status).toBe(409);

    // After the reversal a corrected opening balance can be posted.
    const fixed = await client(app, hsOwner).post(`/accounts/${accountId}/opening-balance`, { amount: '1000000', date: '2026-12-01' }, key());
    expect(fixed.status).toBe(201);
    expect((await client(app, hsOwner).get('/accounts')).body[0].balance).toBe('1000000.00');
  });

  it('money-posting requests need an idempotency key and positive amounts', async () => {
    expect((await client(app, hsOwner).post(`/accounts/${accountId}/opening-balance`, { amount: '10', date: '2026-12-01' })).status).toBe(400);
    const neg = await client(app, hsOwner).post(`/accounts/${accountId}/opening-balance`, { amount: '-10', date: '2026-12-01' }, key());
    expect(neg.status).toBe(400);
    expect(neg.body.fields.amount).toBeDefined();
  });

  it('the database rejects unbalanced entries and edits to posted lines', async () => {
    const c = new pg.Client({ connectionString: APP_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(`select set_config('app.company_id', $1, true)`, [hs.id]);
      const acc = await c.query(`select id from ledger_account where system_key in ('cash', 'opening_equity') order by code`);
      const e = await c.query(
        `insert into journal_entry (company_id, number, date, source_type, posted_by) values ($1, 'TEST-1', '2026-12-01', 'test', $1) returning id`,
        [hs.id],
      );
      await c.query(`insert into journal_line (entry_id, company_id, ledger_account_id, debit) values ($1, $2, $3, 100)`, [e.rows[0].id, hs.id, acc.rows[0].id]);
      await c.query(`insert into journal_line (entry_id, company_id, ledger_account_id, credit) values ($1, $2, $3, 90)`, [e.rows[0].id, hs.id, acc.rows[1].id]);
      await expect(c.query('COMMIT')).rejects.toThrow(/unbalanced/);

      await c.query('BEGIN');
      await c.query(`select set_config('app.company_id', $1, true)`, [hs.id]);
      await expect(c.query(`update journal_line set debit = debit + 1`)).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      await c.query(`select set_config('app.company_id', $1, true)`, [hs.id]);
      await expect(c.query(`delete from journal_entry`)).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
  });

  it('document numbers are per company', async () => {
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    const { rows } = await c.query(`select company_id, count(*)::int n, count(distinct number)::int d from journal_entry group by company_id`);
    await c.end();
    for (const r of rows) expect(r.n).toBe(r.d);
  });
});

describe('Sessions', () => {
  it('rotates refresh tokens and ends all sessions when an old one is reused', async () => {
    const s = await login(app, HS_OWNER.email, HS_OWNER.password);
    const r1 = await client(app).post('/auth/refresh', { refreshToken: s.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);
    // Reusing the rotated token is treated as theft.
    expect((await client(app).post('/auth/refresh', { refreshToken: s.refreshToken })).status).toBe(401);
    expect((await client(app).post('/auth/refresh', { refreshToken: r1.body.refreshToken })).status).toBe(401);
  });

  it('web sessions use httpOnly cookies and require the request header on writes', async () => {
    const agent = request.agent(app.getHttpServer());
    const res = await agent.post('/api/v1/auth/login').set('x-client', 'web').send({ identifier: HS_OWNER.email, password: HS_OWNER.password });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBe('');
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    expect(cookies.some((c) => c.startsWith('seds_at=') && /HttpOnly/i.test(c))).toBe(true);
    expect((await agent.get('/api/v1/me')).status).toBe(200);
    expect((await agent.patch('/api/v1/company/profile').send({ address: 'x' })).status).toBe(403);
    expect((await agent.patch('/api/v1/company/profile').set('x-requested-with', 'seds').send({ address: 'Office 1, Lahore' })).status).toBe(200);
  });

  it('wrong passwords are refused without revealing whether the user exists', async () => {
    const a = await client(app).post('/auth/login', { identifier: HS_OWNER.email, password: 'wrong-password' });
    const b = await client(app).post('/auth/login', { identifier: 'nobody@nowhere.test', password: 'wrong-password' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });
});
