import { execFileSync } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';
import { ADMIN_URL, OWNER_URL, PASSWORDS, PLATFORM_ADMIN, TEST_DB } from './env';

/** Fresh database for each run: bootstrap roles, apply migrations, seed the SEDS admin. */
export default async function setup() {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.end();

  const dbPkg = path.resolve(__dirname, '../../../packages/db');
  const env = {
    ...process.env,
    DATABASE_URL_ADMIN: ADMIN_URL,
    DB_NAME: TEST_DB,
    DB_OWNER_PASSWORD: PASSWORDS.owner,
    DB_APP_PASSWORD: PASSWORDS.app,
    DB_PLATFORM_PASSWORD: PASSWORDS.platform,
    DATABASE_URL_OWNER: OWNER_URL,
    PLATFORM_ADMIN_EMAIL: PLATFORM_ADMIN.email,
    PLATFORM_ADMIN_PASSWORD: PLATFORM_ADMIN.password,
  };
  const run = (script: string) => execFileSync('pnpm', ['run', '--silent', script], { cwd: dbPkg, env, stdio: 'pipe' });
  run('bootstrap');
  run('migrate');
  run('seed');
}
