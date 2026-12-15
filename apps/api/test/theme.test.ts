/**
 * Welcome screen and company themes: logo colours, theme settings, the
 * user's own welcome/tour choices, and PDFs in the company colour.
 */
import type { INestApplication } from '@nestjs/common';
import type { CompanyProfile, Me } from '@seds/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, client, createCompany, createTestApp, loginPlatform } from './harness';

let app: INestApplication;
let platform: string;
let hs: { company: { id: string }; token: string };
let other: { company: { id: string }; token: string };

/** A logo: teal mark and amber stripe on a white background. */
async function logoPng() {
  const base = sharp({ create: { width: 120, height: 60, channels: 4, background: '#ffffff' } });
  const teal = await sharp({ create: { width: 60, height: 60, channels: 4, background: '#0f766e' } }).png().toBuffer();
  const amber = await sharp({ create: { width: 30, height: 30, channels: 4, background: '#f59e0b' } }).png().toBuffer();
  return base
    .composite([
      { input: teal, left: 0, top: 0 },
      { input: amber, left: 80, top: 15 },
    ])
    .png()
    .toBuffer();
}

beforeAll(async () => {
  app = await createTestApp();
  platform = (await loginPlatform(app)).accessToken;
  hs = await createCompany(app, platform, { name: 'Home Solution Theme', email: 'owner@hs-theme.test' });
  other = await createCompany(app, platform, { name: 'Other Theme Co', email: 'owner@other-theme.test' });
});

afterAll(async () => {
  await app?.close();
});

describe('company theme', () => {
  it('starts with no company theme and switching allowed', async () => {
    const p = (await client(app, hs.token).get('/company/profile')).body as CompanyProfile;
    expect(p.companyTheme).toBeNull();
    expect(p.logoPalette).toEqual([]);
    expect(p.themeDefault).toBe('company');
    expect(p.themeUserSwitch).toBe(true);
    expect(p.themePdf).toBe(true);
  });

  it('reads the colours from an uploaded logo and works out the theme', async () => {
    const r = await client(app, hs.token).post('/company/logo').attach('file', await logoPng(), { filename: 'logo.png', contentType: 'image/png' });
    expect(r.status).toBe(200);
    const p = r.body as CompanyProfile;
    expect(p.logoPalette[0]).toBe('#0f766e');
    expect(p.logoPalette).toContain('#f59e0b');
    expect(p.companyTheme).toMatchObject({ primary: '#0f766e', accent: '#f59e0b' });
    // The other company is untouched.
    const o = (await client(app, other.token).get('/company/profile')).body as CompanyProfile;
    expect(o.companyTheme).toBeNull();
  });

  it('the admin fine-tunes colours and defaults; reset goes back to the logo', async () => {
    const r = await client(app, hs.token).patch('/company/profile', {
      brandColor: '#BE123C',
      themeSidebarColor: '#111111',
      themeDefault: 'basic',
      themeUserSwitch: false,
      themePdf: false,
    });
    expect(r.status).toBe(200);
    expect(r.body.companyTheme).toEqual({ primary: '#be123c', sidebar: '#111111', accent: '#f59e0b' });
    expect(r.body).toMatchObject({ themeDefault: 'basic', themeUserSwitch: false, themePdf: false });

    const bad = await client(app, hs.token).patch('/company/profile', { themeDefault: 'neon' });
    expect(bad.status).toBe(400);

    const reset = await client(app, hs.token).post('/company/theme/reset');
    expect(reset.status).toBe(200);
    expect(reset.body.companyTheme.primary).toBe('#0f766e');
    expect(reset.body.themeSidebarColor).toBeNull();
    // Reset touches colours only, not who sees the theme.
    expect(reset.body.themeDefault).toBe('basic');
    await client(app, hs.token).patch('/company/profile', { themeDefault: 'company', themeUserSwitch: true, themePdf: true });
  });

  it('only admins change the theme; everyone sees it on /me', async () => {
    const site = await addEmployee(app, hs.token, 'site_manager', 'site@hs-theme.test');
    expect((await client(app, site.token).patch('/company/profile', { themeDefault: 'basic' })).status).toBe(403);
    expect((await client(app, site.token).post('/company/theme/reset')).status).toBe(403);
    const me = (await client(app, site.token).get('/me')).body as Me;
    expect(me.company?.companyTheme?.primary).toBe('#0f766e');
  });

  it('PDFs use the company colour only while the admin has it on', async () => {
    const cust = await client(app, hs.token).post('/customers', { name: 'Mr. ABC', phone: '0321-7654321', address: 'House 1, Lahore' });
    const q = await client(app, hs.token).post('/quotations', { customerId: cust.body.id, location: 'Plot 50', contractType: 'without_material', coveredArea: '2000', rate: '600' });
    expect(q.status).toBe(201);
    const doc = () => client(app, hs.token).get(`/quotations/${q.body.id}/document?format=html`);
    const quote = (await doc()).text;
    expect(quote).toContain('--doc: #0f766e');
    await client(app, hs.token).patch('/company/profile', { themePdf: false });
    const plain = (await doc()).text;
    expect(plain).not.toContain('--doc: #0f766e');
    await client(app, hs.token).patch('/company/profile', { themePdf: true });
  });
});

describe('welcome screen and tour', () => {
  it('each user records their own choices', async () => {
    const me = (await client(app, hs.token).get('/me')).body as Me;
    expect(me.user).toMatchObject({ welcomeHidden: false, tourDone: false });

    const r = await client(app, hs.token).post('/me/prefs', { welcomeHidden: true, tourDone: true });
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ welcomeHidden: true, tourDone: true });

    // Another user is unaffected.
    const o = (await client(app, other.token).get('/me')).body as Me;
    expect(o.user).toMatchObject({ welcomeHidden: false, tourDone: false });

    const back = await client(app, hs.token).post('/me/prefs', { welcomeHidden: false });
    expect(back.body.user).toMatchObject({ welcomeHidden: false, tourDone: true });
    expect((await client(app, hs.token).post('/me/prefs', { welcomeHidden: 'yes' })).status).toBe(400);
    expect((await client(app).post('/me/prefs', { tourDone: true })).status).toBe(401);
  });
});
