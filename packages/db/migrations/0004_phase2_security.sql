-- Phase 2: grants, row-level security and seeding for customers, quotations, projects, contracts and receipts.

GRANT SELECT, INSERT ON attachment TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON customer, quotation, stage_template, project, contract TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON quotation_line, contract_line, project_assignment TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON contract_variation, project_stage_log, receipt_allocation TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON payment_stage, project_budget_line TO seds_app;
--> statement-breakpoint
-- A posted receipt is never edited; only its status flips when it is reversed.
GRANT SELECT, INSERT ON client_receipt TO seds_app;
--> statement-breakpoint
GRANT UPDATE (status, reversal_entry_id) ON client_receipt TO seds_app;
--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'attachment', 'customer', 'quotation', 'quotation_line', 'stage_template', 'project', 'project_assignment',
    'contract', 'contract_line', 'contract_variation', 'payment_stage', 'project_stage_log', 'project_budget_line',
    'client_receipt', 'receipt_allocation'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO seds_app USING (company_id = app_current_company()) WITH CHECK (company_id = app_current_company())',
      t
    );
  END LOOP;
END $$;
--> statement-breakpoint

-- Child rows must belong to the same company as their parent, even if the API had a bug.
CREATE OR REPLACE FUNCTION same_company_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE parent_company uuid; parent_table text := TG_ARGV[0]; parent_col text := TG_ARGV[1]; parent_id uuid;
BEGIN
  EXECUTE format('SELECT ($1).%I', parent_col) INTO parent_id USING NEW;
  IF parent_id IS NULL THEN RETURN NEW; END IF;
  EXECUTE format('SELECT company_id FROM %I WHERE id = $1', parent_table) INTO parent_company USING parent_id;
  IF parent_company IS DISTINCT FROM NEW.company_id THEN
    RAISE EXCEPTION '%.% points at a record of another company', TG_TABLE_NAME, parent_col
      USING ERRCODE = '23514', CONSTRAINT = 'same_company';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('quotation', 'customer_id', 'customer'),
    ('quotation_line', 'quotation_id', 'quotation'),
    ('project', 'customer_id', 'customer'),
    ('project', 'current_stage_id', 'stage_template'),
    ('project_assignment', 'project_id', 'project'),
    ('contract', 'project_id', 'project'),
    ('contract', 'quotation_id', 'quotation'),
    ('contract', 'attachment_id', 'attachment'),
    ('contract_line', 'contract_id', 'contract'),
    ('contract_variation', 'contract_id', 'contract'),
    ('payment_stage', 'contract_id', 'contract'),
    ('project_stage_log', 'project_id', 'project'),
    ('project_stage_log', 'stage_id', 'stage_template'),
    ('project_budget_line', 'project_id', 'project'),
    ('client_receipt', 'customer_id', 'customer'),
    ('client_receipt', 'project_id', 'project'),
    ('client_receipt', 'money_account_id', 'money_account'),
    ('client_receipt', 'attachment_id', 'attachment'),
    ('receipt_allocation', 'receipt_id', 'client_receipt'),
    ('receipt_allocation', 'payment_stage_id', 'payment_stage'),
    ('journal_line', 'project_id', 'project'),
    ('journal_line', 'customer_id', 'customer')
  ) AS v(tbl, col, parent) LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I FOR EACH ROW EXECUTE FUNCTION same_company_check(%L, %L)',
      r.tbl || '_' || r.col || '_company', r.col, r.tbl, r.parent, r.col
    );
  END LOOP;
END $$;
--> statement-breakpoint

-- Catalog data a company starts with (project stages now; trade and expense categories in later phases).
CREATE OR REPLACE FUNCTION seed_company_catalog(p_company uuid, p_kind text, p_rows jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_kind = 'stages' THEN
    INSERT INTO stage_template (company_id, name, sequence)
    SELECT p_company, r->>'name', (r->>'sequence')::int FROM jsonb_array_elements(p_rows) r
    ON CONFLICT (company_id, name) DO NOTHING;
  ELSE
    RAISE EXCEPTION 'unknown catalog %', p_kind;
  END IF;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION seed_company_catalog(uuid, text, jsonb) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION seed_company_catalog(uuid, text, jsonb) TO seds_platform;
--> statement-breakpoint

-- Existing companies: default stages and the phase 2 permissions for their system roles.
DO $$
DECLARE c uuid;
BEGIN
  FOR c IN SELECT id FROM company LOOP
    PERFORM seed_company_catalog(c, 'stages', (
      SELECT jsonb_agg(jsonb_build_object('name', n, 'sequence', i * 10))
        FROM unnest(ARRAY['Excavation','Compaction','Foundation','DPC','Ground-floor structure','Ground-floor roof',
                          'First-floor structure','First-floor roof','Brickwork','Plaster','Finishing','Completed'])
             WITH ORDINALITY AS s(n, i)));
  END LOOP;
END $$;
--> statement-breakpoint
INSERT INTO role_permission (company_id, role_id, permission_key, project_scoped)
SELECT r.company_id, r.id, k.key, false FROM role r CROSS JOIN (VALUES ('customer.manage'), ('project.update_stage')) AS k(key)
 WHERE r.system_key = 'owner'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permission (company_id, role_id, permission_key, project_scoped)
SELECT r.company_id, r.id, 'project.update_stage', true FROM role r WHERE r.system_key = 'site_manager'
ON CONFLICT DO NOTHING;
