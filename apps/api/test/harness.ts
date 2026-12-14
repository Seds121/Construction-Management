import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { json } from 'express';
import { mkdtempSync } from 'node:fs';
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
