/** Test database settings. CI and local runs can override with TEST_DATABASE_URL_ADMIN. */
export const ADMIN_URL = process.env.TEST_DATABASE_URL_ADMIN ?? 'postgres://postgres@localhost:5432/postgres';
export const TEST_DB = process.env.TEST_DB_NAME ?? 'seds_test';
const PASSWORDS = { owner: 'test_owner_pw', app: 'test_app_pw', platform: 'test_platform_pw' };

function urlFor(user: string, password: string) {
  const u = new URL(ADMIN_URL);
  u.username = user;
  u.password = password;
  u.pathname = `/${TEST_DB}`;
  return u.toString();
}

export const OWNER_URL = urlFor('seds_owner', PASSWORDS.owner);
export const APP_URL = urlFor('seds_app', PASSWORDS.app);
export const PLATFORM_URL = urlFor('seds_platform', PASSWORDS.platform);
export { PASSWORDS };

export const PLATFORM_ADMIN = { email: 'admin@seds.test', password: 'platform-admin-pass-1' };
