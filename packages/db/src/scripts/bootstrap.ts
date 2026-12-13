/**
 * One-time setup by a database administrator: creates the three login roles
 * and the database. Safe to run again.
 *
 *   DATABASE_URL_ADMIN=postgres://postgres@localhost:5432/postgres \
 *   DB_NAME=seds DB_OWNER_PASSWORD=... DB_APP_PASSWORD=... DB_PLATFORM_PASSWORD=... \
 *   pnpm db:bootstrap
 */
import pg from 'pg';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

async function main() {
  const admin = new pg.Client({ connectionString: required('DATABASE_URL_ADMIN') });
  await admin.connect();
  const dbName = process.env.DB_NAME ?? 'seds';
  const roles: [string, string, string][] = [
    ['seds_owner', required('DB_OWNER_PASSWORD'), ''],
    ['seds_app', required('DB_APP_PASSWORD'), 'NOBYPASSRLS'],
    ['seds_platform', required('DB_PLATFORM_PASSWORD'), 'NOBYPASSRLS'],
  ];
  for (const [name, password, extra] of roles) {
    const exists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name]);
    const verb = exists.rowCount ? 'ALTER' : 'CREATE';
    const pw = await admin.query('SELECT quote_literal($1) AS q', [password]);
    await admin.query(`${verb} ROLE ${name} LOGIN ${extra} PASSWORD ${pw.rows[0].q}`);
    console.log(`${verb === 'CREATE' ? 'created' : 'updated'} role ${name}`);
  }
  const db = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
  if (!db.rowCount) {
    await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(dbName)} OWNER seds_owner`);
    console.log(`created database ${dbName}`);
  }
  await admin.end();

  // gen_random_uuid() is built in since PostgreSQL 13; make sure the owner can create in public.
  const url = new URL(required('DATABASE_URL_ADMIN'));
  url.pathname = `/${dbName}`;
  const onDb = new pg.Client({ connectionString: url.toString() });
  await onDb.connect();
  await onDb.query('GRANT ALL ON SCHEMA public TO seds_owner');
  await onDb.query('ALTER SCHEMA public OWNER TO seds_owner');
  await onDb.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
