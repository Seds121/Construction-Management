/**
 * SEDS console home and activity log: licence and user figures across
 * companies, the console's audit trail, and that company staff cannot read it.
 */
import type { INestApplication } from '@nestjs/common';
import type { PlatformActivityPage, PlatformOverview, PlatformSignIn } from '@seds/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, createCompany, createTestApp, loginPlatform } from './harness';

let app: INestApplication;
let platform: string;
let a: { company: { id: string }; token: string };
let b: { company: { id: string }; token: string };

const soon = () => new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  app = await createTestApp();
  platform = (await loginPlatform(app)).accessToken;
  a = await createCompany(app, platform, { name: 'Console Alpha', email: 'owner@console-alpha.test' });
  b = await createCompany(app, platform, { name: 'Console Beta', email: 'owner@console-beta.test' });
  await client(app, platform).patch(`/platform/companies/${a.company.id}`, { licenceEnd: soon() }).expect(200);
});

afterAll(async () => {
  await app?.close();
});

describe('SEDS console overview', () => {
  it('counts companies, licences, users and modules without business figures', async () => {
    const res = await client(app, platform).get('/platform/overview').expect(200);
    const o = res.body as PlatformOverview;
    expect(o.companies.total).toBeGreaterThanOrEqual(2);
    expect(o.companies.expiringSoon).toBeGreaterThanOrEqual(1);
    expect(o.users.total).toBeGreaterThanOrEqual(2);
    expect(o.users.signedInLast7Days).toBeGreaterThanOrEqual(2);
    expect(o.growth).toHaveLength(6);
    expect(o.modules.find((m) => m.key === 'sales')!.companies).toBeGreaterThanOrEqual(2);
    const alpha = o.perCompany.find((p) => p.companyId === a.company.id)!;
    expect(alpha.users).toBe(1);
    expect(alpha.lastSignInAt).not.toBeNull();
    expect(o.recentActivity.length).toBeGreaterThan(0);
    expect(o.recentSignIns.some((s) => s.name === 'Console Alpha Owner' && s.companyName === 'Console Alpha')).toBe(true);
    expect(JSON.stringify(o)).not.toMatch(/password/i);
  });

  it('is for SEDS administrators only', async () => {
    await client(app, a.token).get('/platform/overview').expect(403);
    await client(app, a.token).get('/platform/activity').expect(403);
    await client(app, a.token).get('/platform/sign-ins').expect(403);
    await client(app).get('/platform/overview').expect(401);
  });
});

describe('SEDS console activity log', () => {
  it('lists console actions newest first with company and actor names', async () => {
    const res = await client(app, platform).get(`/platform/activity?companyId=${a.company.id}`).expect(200);
    const page = res.body as PlatformActivityPage;
    const actions = page.items.map((i) => i.action);
    expect(actions[0]).toBe('company.update');
    expect(actions).toContain('company.create');
    expect(actions).toContain('company.admin_create');
    expect(page.items.every((i) => i.companyName === 'Console Alpha')).toBe(true);
    expect(page.items[0]!.actorName).toBeTruthy();
  });

  it('filters by action and pages with nextBefore', async () => {
    const created = (await client(app, platform).get('/platform/activity?action=company.create').expect(200)).body as PlatformActivityPage;
    expect(created.items.length).toBeGreaterThanOrEqual(2);
    expect(created.items.every((i) => i.action === 'company.create')).toBe(true);

    const first = (await client(app, platform).get('/platform/activity?limit=2').expect(200)).body as PlatformActivityPage;
    expect(first.items).toHaveLength(2);
    expect(first.nextBefore).not.toBeNull();
    const next = (await client(app, platform).get(`/platform/activity?limit=2&before=${encodeURIComponent(first.nextBefore!)}`).expect(200))
      .body as PlatformActivityPage;
    expect(next.items[0]!.at <= first.items[1]!.at).toBe(true);
    const all = (await client(app, platform).get('/platform/activity?limit=4').expect(200)).body as PlatformActivityPage;
    expect([...first.items, ...next.items].map((i) => i.id)).toEqual(all.items.map((i) => i.id));
    expect(next.items.map((i) => i.id)).not.toContain(first.items[0]!.id);
  });

  it('rejects a bad filter', async () => {
    await client(app, platform).get('/platform/activity?companyId=nope').expect(400);
  });

  it('lists recent sign-ins', async () => {
    const res = await client(app, platform).get('/platform/sign-ins').expect(200);
    const rows = res.body as PlatformSignIn[];
    expect(rows.some((r) => r.isPlatformAdmin)).toBe(true);
    expect(rows.some((r) => r.companyName === 'Console Beta')).toBe(true);
  });
});
