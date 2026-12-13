import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createDb, type Db, type TenantScope, type Tx, withTenant, withUser } from '@seds/db';
import type { Pool } from 'pg';
import { CONFIG, type Config } from '../config';

export const TENANT_DB = Symbol('TENANT_DB');
export const PLATFORM_DB = Symbol('PLATFORM_DB');

interface DbHandle {
  db: Db;
  pool: Pool;
}

/** Tenant database access. Every query runs inside a transaction scoped to one company. */
export class TenantDb {
  constructor(public readonly db: Db) {}

  run<T>(scope: TenantScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withTenant(this.db, scope, fn);
  }

  asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withUser(this.db, userId, fn);
  }
}

/** SEDS console database access: companies, licences and users only. */
export class PlatformDb {
  constructor(public readonly db: Db) {}

  run<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: TENANT_DB,
      inject: [CONFIG],
      useFactory: (c: Config): DbHandle => createDb(c.DATABASE_URL, 10),
    },
    {
      provide: PLATFORM_DB,
      inject: [CONFIG],
      useFactory: (c: Config): DbHandle => createDb(c.DATABASE_URL_PLATFORM, 3),
    },
    { provide: TenantDb, inject: [TENANT_DB], useFactory: (h: DbHandle) => new TenantDb(h.db) },
    { provide: PlatformDb, inject: [PLATFORM_DB], useFactory: (h: DbHandle) => new PlatformDb(h.db) },
  ],
  exports: [TenantDb, PlatformDb],
})
export class DbModule implements OnApplicationShutdown {
  constructor(
    @Inject(TENANT_DB) private readonly tenant: DbHandle,
    @Inject(PLATFORM_DB) private readonly platform: DbHandle,
  ) {}

  async onApplicationShutdown() {
    await Promise.all([this.tenant.pool.end(), this.platform.pool.end()]);
  }
}
