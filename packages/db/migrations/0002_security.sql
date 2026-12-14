-- Roles, grants, row-level security, ledger integrity and provisioning.
--
-- Database roles (created by `pnpm db:bootstrap`, see sql/bootstrap-roles.sql):
--   seds_owner     owns the schema and runs migrations. Never used by the API at runtime.
--   seds_app       the API's tenant connection. Subject to row-level security on company_id.
--   seds_platform  the SEDS admin console. Sees companies, licences and users, never business tables.

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO seds_app, seds_platform;
--> statement-breakpoint
CREATE SEQUENCE company_code_seq START 1;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Grants. Posted ledger rows get SELECT and INSERT only: no UPDATE, no DELETE.

GRANT SELECT ON company TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON company_profile TO seds_app;
--> statement-breakpoint
GRANT SELECT ON module_entitlement TO seds_app;
--> statement-breakpoint
GRANT SELECT ON app_user TO seds_app;
--> statement-breakpoint
GRANT UPDATE (name, password_hash, updated_at) ON app_user TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON role, role_permission TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON membership TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON refresh_token TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON audit_event TO seds_app;
--> statement-breakpoint
GRANT SELECT, UPDATE ON document_sequence TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON ledger_account TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON money_account TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON journal_entry, journal_line TO seds_app;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE ON company, company_profile, app_user TO seds_platform;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON module_entitlement TO seds_platform;
--> statement-breakpoint
GRANT SELECT ON membership, role TO seds_platform;
--> statement-breakpoint
GRANT SELECT, UPDATE ON refresh_token TO seds_platform;
--> statement-breakpoint
GRANT SELECT, INSERT ON platform_audit_event TO seds_platform;
--> statement-breakpoint
GRANT USAGE ON SEQUENCE company_code_seq TO seds_platform;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Row-level security. The API role is not the table owner, so policies apply to it.

ALTER TABLE company ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY company_app_read ON company FOR SELECT TO seds_app
  USING (id = app_current_company() OR id IN (SELECT m.company_id FROM membership m WHERE m.user_id = app_current_user()));
--> statement-breakpoint
CREATE POLICY company_platform ON company TO seds_platform USING (true) WITH CHECK (true);
--> statement-breakpoint

ALTER TABLE app_user ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY app_user_app ON app_user TO seds_app
  USING (
    id = app_current_user()
    OR EXISTS (SELECT 1 FROM membership m WHERE m.user_id = app_user.id AND m.company_id = app_current_company())
  );
--> statement-breakpoint
CREATE POLICY app_user_platform ON app_user TO seds_platform USING (true) WITH CHECK (true);
--> statement-breakpoint

ALTER TABLE membership ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY membership_app_read ON membership FOR SELECT TO seds_app
  USING (company_id = app_current_company() OR user_id = app_current_user());
--> statement-breakpoint
CREATE POLICY membership_app_insert ON membership FOR INSERT TO seds_app
  WITH CHECK (company_id = app_current_company());
--> statement-breakpoint
CREATE POLICY membership_app_update ON membership FOR UPDATE TO seds_app
  USING (company_id = app_current_company()) WITH CHECK (company_id = app_current_company());
--> statement-breakpoint
CREATE POLICY membership_platform_read ON membership FOR SELECT TO seds_platform USING (true);
--> statement-breakpoint

-- Plain tenant tables: one policy each, same rule for read and write.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'company_profile', 'module_entitlement', 'role', 'role_permission', 'audit_event',
    'document_sequence', 'ledger_account', 'money_account', 'journal_entry', 'journal_line'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO seds_app USING (company_id = app_current_company()) WITH CHECK (company_id = app_current_company())',
      t
    );
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY platform_all ON company_profile TO seds_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY platform_all ON module_entitlement TO seds_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY platform_read ON role FOR SELECT TO seds_platform USING (true);
--> statement-breakpoint
-- A user may read the names of their own roles in other companies (company switcher).
CREATE POLICY role_member_read ON role FOR SELECT TO seds_app
  USING (id IN (SELECT m.role_id FROM membership m WHERE m.user_id = app_current_user()));
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Ledger integrity: every entry balances and has at least two lines, checked at commit.

CREATE OR REPLACE FUNCTION journal_entry_check_balanced(p_entry uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  d numeric; c numeric; n int; mismatched int;
BEGIN
  SELECT coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0), count(*),
         count(*) FILTER (WHERE l.company_id <> e.company_id)
    INTO d, c, n, mismatched
    FROM journal_entry e LEFT JOIN journal_line l ON l.entry_id = e.id
   WHERE e.id = p_entry
   GROUP BY e.id;
  IF n < 2 OR d <> c THEN
    RAISE EXCEPTION 'journal entry % is unbalanced (debit %, credit %, lines %)', p_entry, d, c, n
      USING ERRCODE = '23514', CONSTRAINT = 'journal_entry_balanced';
  END IF;
  IF mismatched > 0 THEN
    RAISE EXCEPTION 'journal entry % has lines from another company', p_entry
      USING ERRCODE = '23514', CONSTRAINT = 'journal_entry_same_company';
  END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION journal_line_balanced_trg() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN PERFORM journal_entry_check_balanced(NEW.entry_id); RETURN NULL; END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION journal_entry_balanced_trg() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN PERFORM journal_entry_check_balanced(NEW.id); RETURN NULL; END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_line_balanced AFTER INSERT ON journal_line
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_line_balanced_trg();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entry_balanced AFTER INSERT ON journal_entry
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_entry_balanced_trg();
--> statement-breakpoint

-- Even the owner cannot rewrite posted money by accident.
CREATE OR REPLACE FUNCTION ledger_immutable_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable once posted; post a reversal instead', TG_TABLE_NAME USING ERRCODE = '42501';
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_entry_immutable BEFORE UPDATE OR DELETE ON journal_entry
  FOR EACH ROW EXECUTE FUNCTION ledger_immutable_trg();
--> statement-breakpoint
CREATE TRIGGER journal_line_immutable BEFORE UPDATE OR DELETE ON journal_line
  FOR EACH ROW EXECUTE FUNCTION ledger_immutable_trg();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Security-definer helpers. They run as the owner and do one narrow job each.

-- Sign-in lookup before any tenant is known.
CREATE OR REPLACE FUNCTION auth_find_user(p_identifier text)
RETURNS TABLE (id uuid, name text, password_hash text, status text, is_platform_admin boolean, locked_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u.id, u.name, u.password_hash, u.status, u.is_platform_admin, u.locked_until
    FROM app_user u
   WHERE lower(u.email) = lower(trim(p_identifier)) OR u.phone = trim(p_identifier)
   LIMIT 1
$$;
--> statement-breakpoint
-- Five failed sign-ins lock the account for 15 minutes.
CREATE OR REPLACE FUNCTION auth_record_login(p_user uuid, p_success boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_success THEN
    UPDATE app_user SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = p_user;
  ELSE
    UPDATE app_user
       SET failed_logins = failed_logins + 1,
           locked_until = CASE WHEN failed_logins + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END
     WHERE id = p_user;
  END IF;
END $$;
--> statement-breakpoint
-- Creates a global identity. Membership (and so visibility) is added by the caller in its tenant.
CREATE OR REPLACE FUNCTION create_app_user(p_name text, p_email text, p_phone text, p_hash text) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO app_user (name, email, phone, password_hash) VALUES (p_name, p_email, p_phone, p_hash) RETURNING id
$$;
--> statement-breakpoint
-- Seeds a new company: roles and permissions, chart of accounts, company account, numbering.
CREATE OR REPLACE FUNCTION provision_company(p_company uuid, p_roles jsonb, p_accounts jsonb, p_sequences jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb; g jsonb; v_role uuid; v_cash uuid;
BEGIN
  FOR r IN SELECT * FROM jsonb_array_elements(p_roles) LOOP
    INSERT INTO role (company_id, name, system_key) VALUES (p_company, r->>'name', r->>'systemKey') RETURNING id INTO v_role;
    FOR g IN SELECT * FROM jsonb_array_elements(r->'grants') LOOP
      INSERT INTO role_permission (company_id, role_id, permission_key, project_scoped)
      VALUES (p_company, v_role, g->>'key', (g->>'projectScoped')::boolean);
    END LOOP;
  END LOOP;

  INSERT INTO ledger_account (company_id, code, name, type, system_key)
  SELECT p_company, a->>'code', a->>'name', a->>'type', a->>'systemKey' FROM jsonb_array_elements(p_accounts) a;

  SELECT id INTO v_cash FROM ledger_account WHERE company_id = p_company AND system_key = 'cash';
  INSERT INTO money_account (company_id, name, kind, ledger_account_id) VALUES (p_company, 'Company account', 'bank', v_cash);

  INSERT INTO document_sequence (company_id, doc_type, prefix, padding)
  SELECT p_company, s->>'docType', s->>'prefix', (s->>'padding')::int FROM jsonb_array_elements(p_sequences) s;
END $$;
--> statement-breakpoint
-- Makes a user an Owner of a company (SEDS creates the first company administrator).
CREATE OR REPLACE FUNCTION grant_company_admin(p_company uuid, p_user uuid, p_by uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role uuid;
BEGIN
  SELECT id INTO v_role FROM role WHERE company_id = p_company AND system_key = 'owner';
  IF v_role IS NULL THEN RAISE EXCEPTION 'company % has no owner role', p_company; END IF;
  INSERT INTO membership (company_id, user_id, role_id, created_by) VALUES (p_company, p_user, v_role, p_by)
  ON CONFLICT (company_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, status = 'active';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_user(text), auth_record_login(uuid, boolean), create_app_user(text, text, text, text),
  provision_company(uuid, jsonb, jsonb, jsonb), grant_company_admin(uuid, uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_user(text), auth_record_login(uuid, boolean), create_app_user(text, text, text, text) TO seds_app, seds_platform;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION provision_company(uuid, jsonb, jsonb, jsonb), grant_company_admin(uuid, uuid, uuid) TO seds_platform;
