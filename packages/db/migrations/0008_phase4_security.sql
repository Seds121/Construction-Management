-- Phase 4: grants, row-level security and seeding for expenses, salaries and owner transactions.

GRANT SELECT, INSERT, UPDATE ON expense_category, employee TO seds_app;
--> statement-breakpoint
-- Salary history rows are append-only.
GRANT SELECT, INSERT ON employee_salary TO seds_app;
--> statement-breakpoint
-- Posted rows: insert only; a reversal flips status and links the reversal entry.
GRANT SELECT, INSERT ON expense, salary_obligation, salary_payment, owner_transaction TO seds_app;
--> statement-breakpoint
GRANT UPDATE (status, reversal_entry_id) ON expense, salary_obligation, salary_payment, owner_transaction TO seds_app;
--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'expense_category', 'expense', 'employee', 'employee_salary', 'salary_obligation', 'salary_payment', 'owner_transaction'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO seds_app USING (company_id = app_current_company()) WITH CHECK (company_id = app_current_company())',
      t
    );
  END LOOP;
END $$;
--> statement-breakpoint
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('expense', 'category_id', 'expense_category'),
    ('expense', 'project_id', 'project'),
    ('expense', 'money_account_id', 'money_account'),
    ('expense', 'attachment_id', 'attachment'),
    ('employee_salary', 'employee_id', 'employee'),
    ('salary_obligation', 'employee_id', 'employee'),
    ('salary_payment', 'employee_id', 'employee'),
    ('salary_payment', 'obligation_id', 'salary_obligation'),
    ('salary_payment', 'money_account_id', 'money_account'),
    ('owner_transaction', 'money_account_id', 'money_account'),
    ('journal_line', 'employee_id', 'employee')
  ) AS v(tbl, col, parent) LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I FOR EACH ROW EXECUTE FUNCTION same_company_check(%L, %L)',
      r.tbl || '_' || r.col || '_company', r.col, r.tbl, r.parent, r.col
    );
  END LOOP;
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION seed_company_catalog(p_company uuid, p_kind text, p_rows jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_kind = 'stages' THEN
    INSERT INTO stage_template (company_id, name, sequence)
    SELECT p_company, r->>'name', (r->>'sequence')::int FROM jsonb_array_elements(p_rows) r
    ON CONFLICT (company_id, name) DO NOTHING;
  ELSIF p_kind = 'trades' THEN
    INSERT INTO trade_category (company_id, name, default_unit)
    SELECT p_company, r->>'name', r->>'defaultUnit' FROM jsonb_array_elements(p_rows) r
    ON CONFLICT (company_id, name) DO NOTHING;
  ELSIF p_kind = 'materials' THEN
    INSERT INTO material (company_id, name, default_unit)
    SELECT p_company, r->>'name', r->>'defaultUnit' FROM jsonb_array_elements(p_rows) r
    ON CONFLICT (company_id, name) DO NOTHING;
  ELSIF p_kind = 'expense_categories' THEN
    INSERT INTO expense_category (company_id, name)
    SELECT p_company, r->>'name' FROM jsonb_array_elements(p_rows) r
    ON CONFLICT (company_id, name) DO NOTHING;
  ELSE
    RAISE EXCEPTION 'unknown catalog %', p_kind;
  END IF;
END $$;
--> statement-breakpoint
DO $$
DECLARE c uuid;
BEGIN
  FOR c IN SELECT id FROM company LOOP
    PERFORM seed_company_catalog(c, 'expense_categories', '[
      {"name":"Office rent"},{"name":"Utilities"},{"name":"Communication"},{"name":"Fuel / transport"},
      {"name":"Office / marketing"},{"name":"Daily expenses"},{"name":"Miscellaneous"}]'::jsonb);
  END LOOP;
END $$;
--> statement-breakpoint
INSERT INTO document_sequence (company_id, doc_type, prefix, padding)
SELECT c.id, s.doc_type, s.prefix, s.padding FROM company c
CROSS JOIN (VALUES ('employee', 'EMP', 3), ('salary_payment', 'SAL', 4), ('owner_transaction', 'OWN', 4)) AS s(doc_type, prefix, padding)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permission (company_id, role_id, permission_key, project_scoped)
SELECT r.company_id, r.id, 'salary.manage', false FROM role r
 WHERE r.system_key IN ('owner', 'accountant')
ON CONFLICT DO NOTHING;
