/** Fails when a table holding company data has no row-level security, or the API role could bypass it. */
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { OWNER_URL } from './env';

describe('row-level security coverage', () => {
  it('every table with a company_id column has RLS enabled and a policy for the API role', async () => {
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      const { rows } = await c.query(`
        select t.relname as table, t.relrowsecurity as rls,
               exists (select 1 from pg_policy p where p.polrelid = t.oid
                        and (select oid from pg_roles where rolname = 'seds_app') = any(p.polroles)) as app_policy
          from pg_class t
          join pg_namespace n on n.oid = t.relnamespace and n.nspname = 'public'
         where t.relkind = 'r'
           and exists (select 1 from pg_attribute a where a.attrelid = t.oid and a.attname = 'company_id' and not a.attisdropped)
      `);
      // refresh_token and platform_audit_event carry company_id as a reference only and are not readable as tenant data.
      const exempt = new Set(['refresh_token', 'platform_audit_event']);
      const failing = rows.filter((r) => !exempt.has(r.table) && (!r.rls || !r.app_policy)).map((r) => r.table);
      expect(rows.length).toBeGreaterThan(8);
      expect(failing).toEqual([]);

      const roles = await c.query(`select rolname, rolbypassrls, rolsuper from pg_roles where rolname in ('seds_app', 'seds_platform')`);
      for (const r of roles.rows) {
        expect(r.rolbypassrls).toBe(false);
        expect(r.rolsuper).toBe(false);
      }
      const owners = await c.query(`select distinct tableowner from pg_tables where schemaname = 'public'`);
      expect(owners.rows.map((r) => r.tableowner)).toEqual(['seds_owner']);
    } finally {
      await c.end();
    }
  });

  it('the platform role cannot read platform-excluded tables', async () => {
    const c = new pg.Client({ connectionString: OWNER_URL });
    await c.connect();
    try {
      const { rows } = await c.query(`
        select table_name from information_schema.role_table_grants
         where grantee = 'seds_platform' and privilege_type = 'SELECT' order by table_name`);
      expect(rows.map((r) => r.table_name)).toEqual([
        'app_user', 'company', 'company_profile', 'membership', 'module_entitlement', 'platform_audit_event', 'refresh_token', 'role',
      ]);
    } finally {
      await c.end();
    }
  });
});
