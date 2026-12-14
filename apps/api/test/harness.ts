import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json } from 'express';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { configureApp } from '../src/setup';
import { APP_URL, PLATFORM_ADMIN, PLATFORM_URL } from './env';

export async function createTestApp(): Promise<INestApplication> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: APP_URL,
    DATABASE_URL_PLATFORM: PLATFORM_URL,
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: mkdtempSync(path.join(tmpdir(), 'seds-storage-')),
    LOGIN_RATE_LIMIT_PER_MINUTE: '1000',
    PDF_CHROMIUM_PATH: process.env.PDF_CHROMIUM_PATH ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined),
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
  const app = moduleRef.createNestApplication({ bodyParser: false });
  app.use(json({ limit: '256kb' }));
  configureApp(app, config);
  await app.init();
  return app;
}

/** Small helper around supertest with a bearer token (mobile-style client). */
export function client(app: INestApplication, token?: string) {
  const auth = (r: request.Test) => (token ? r.set('authorization', `Bearer ${token}`) : r);
  const srv = app.getHttpServer();
  return {
    get: (p: string) => auth(request(srv).get(`/api/v1${p}`)),
    post: (p: string, body?: object, key?: string) => {
      const r = auth(request(srv).post(`/api/v1${p}`));
      if (key) r.set('idempotency-key', key);
      return body ? r.send(body) : r;
    },
    patch: (p: string, body: object) => auth(request(srv).patch(`/api/v1${p}`)).send(body),
    put: (p: string, body: object) => auth(request(srv).put(`/api/v1${p}`)).send(body),
  };
}

export async function login(app: INestApplication, identifier: string, password: string, companyId?: string) {
  const res = await client(app).post('/auth/login', { identifier, password, companyId });
  if (res.status !== 200) throw new Error(`login ${identifier} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { accessToken: string; refreshToken: string; me: { company: { companyId: string } | null } };
}

export const loginPlatform = (app: INestApplication) => login(app, PLATFORM_ADMIN.email, PLATFORM_ADMIN.password);

let keySeq = 0;
/** A fresh idempotency key, as the apps generate when a form opens. */
export const newKey = () => `test-key-${Date.now()}-${++keySeq}-${Math.random().toString(36).slice(2, 8)}`;

export const ALL_MODULES = ['projects', 'sales', 'teams', 'purchasing', 'transfers', 'expenses', 'finance', 'documents'];

/** Creates a company through the SEDS console and signs its owner in. */
export async function createCompany(
  app: INestApplication,
  platformToken: string,
  opts: { name: string; email: string; password?: string; modules?: string[] },
) {
  const password = opts.password ?? 'owner-password-123';
  const res = await client(app, platformToken).post('/platform/companies', {
    name: opts.name,
    address: `${opts.name} head office`,
    phones: ['0300-1234567'],
    modules: opts.modules ?? ALL_MODULES,
    admin: { name: `${opts.name} Owner`, email: opts.email, password },
  });
  if (res.status !== 201) throw new Error(`create company failed: ${res.status} ${JSON.stringify(res.body)}`);
  const session = await login(app, opts.email, password);
  return { company: res.body as { id: string; code: string; name: string }, token: session.accessToken };
}

/** Adds an employee with one of the seeded roles and signs them in. */
export async function addEmployee(
  app: INestApplication,
  ownerToken: string,
  systemKey: 'owner' | 'accountant' | 'site_manager' | 'data_entry',
  email: string,
) {
  const roles = (await client(app, ownerToken).get('/roles')).body as { id: string; systemKey: string | null }[];
  const role = roles.find((r) => r.systemKey === systemKey)!;
  const password = 'employee-password-1';
  const res = await client(app, ownerToken).post('/users', { name: `${systemKey} user`, email, password, roleId: role.id });
  if (res.status !== 201) throw new Error(`add employee failed: ${res.status} ${JSON.stringify(res.body)}`);
  const session = await login(app, email, password);
  return { id: res.body.id as string, token: session.accessToken };
}
