/**
 * Creates (or resets the password of) the first SEDS platform administrator.
 *   DATABASE_URL_OWNER=... PLATFORM_ADMIN_EMAIL=... PLATFORM_ADMIN_PASSWORD=... pnpm db:seed
 */
import { hash } from '@node-rs/argon2';
import pg from 'pg';

async function main() {
  const url = process.env.DATABASE_URL_OWNER;
  const email = process.env.PLATFORM_ADMIN_EMAIL;
  const password = process.env.PLATFORM_ADMIN_PASSWORD;
  const name = process.env.PLATFORM_ADMIN_NAME ?? 'SEDS Administrator';
  if (!url || !email || !password) throw new Error('DATABASE_URL_OWNER, PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD are required');
  if (password.length < 10) throw new Error('PLATFORM_ADMIN_PASSWORD must be at least 10 characters');

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const passwordHash = await hash(password);
  const existing = await client.query('SELECT id FROM app_user WHERE lower(email) = lower($1)', [email]);
  if (existing.rowCount) {
    await client.query('UPDATE app_user SET password_hash = $2, is_platform_admin = true, updated_at = now() WHERE id = $1', [
      existing.rows[0].id,
      passwordHash,
    ]);
    console.log(`updated platform admin ${email}`);
  } else {
    await client.query('INSERT INTO app_user (name, email, password_hash, is_platform_admin) VALUES ($1, $2, $3, true)', [
      name,
      email.toLowerCase(),
      passwordHash,
    ]);
    console.log(`created platform admin ${email}`);
  }
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
