-- Phase 3: grants, row-level security and seeding for teams, purchasing and transfers.

GRANT SELECT, INSERT, UPDATE ON trade_category, team, work_assignment, supplier, material TO seds_app;
--> statement-breakpoint
-- Posted rows: insert only; a reversal flips status and links the reversal entry.
GRANT SELECT, INSERT ON work_measurement, team_payment, purchase_invoice, purchase_line, supplier_payment,
  supplier_payment_allocation, purchase_return, material_transfer TO seds_app;
--> statement-breakpoint
GRANT UPDATE (status, reversal_entry_id) ON work_measurement, team_payment, purchase_invoice, supplier_payment,
  purchase_return, material_transfer TO seds_app;
--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'trade_category', 'team', 'work_assignment', 'work_measurement', 'team_payment', 'supplier', 'material',
    'purchase_invoice', 'purchase_line', 'supplier_payment', 'supplier_payment_allocation', 'purchase_return', 'material_transfer'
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
    ('team', 'category_id', 'trade_category'),
    ('work_assignment', 'team_id', 'team'),
    ('work_assignment', 'project_id', 'project'),
    ('work_assignment', 'category_id', 'trade_category'),
    ('work_measurement', 'assignment_id', 'work_assignment'),
    ('team_payment', 'team_id', 'team'),
    ('team_payment', 'project_id', 'project'),
    ('team_payment', 'assignment_id', 'work_assignment'),
    ('team_payment', 'money_account_id', 'money_account'),
    ('team_payment', 'attachment_id', 'attachment'),
    ('purchase_invoice', 'supplier_id', 'supplier'),
    ('purchase_invoice', 'project_id', 'project'),
    ('purchase_invoice', 'money_account_id', 'money_account'),
    ('purchase_invoice', 'attachment_id', 'attachment'),
    ('purchase_line', 'invoice_id', 'purchase_invoice'),
    ('purchase_line', 'material_id', 'material'),
    ('supplier_payment', 'supplier_id', 'supplier'),
    ('supplier_payment', 'money_account_id', 'money_account'),
    ('supplier_payment', 'attachment_id', 'attachment'),
    ('supplier_payment_allocation', 'payment_id', 'supplier_payment'),
    ('supplier_payment_allocation', 'invoice_id', 'purchase_invoice'),
    ('purchase_return', 'invoice_id', 'purchase_invoice'),
    ('purchase_return', 'purchase_line_id', 'purchase_line'),
    ('material_transfer', 'from_project_id', 'project'),
    ('material_transfer', 'to_project_id', 'project'),
    ('material_transfer', 'purchase_line_id', 'purchase_line'),
    ('material_transfer', 'material_id', 'material'),
    ('journal_line', 'supplier_id', 'supplier'),
    ('journal_line', 'team_id', 'team')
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
  ELSE
    RAISE EXCEPTION 'unknown catalog %', p_kind;
  END IF;
END $$;
--> statement-breakpoint
DO $$
DECLARE c uuid;
BEGIN
  FOR c IN SELECT id FROM company LOOP
    PERFORM seed_company_catalog(c, 'trades', '[
      {"name":"Steel fixing","defaultUnit":"tonne"},{"name":"Shuttering","defaultUnit":"sq_ft"},
      {"name":"Brickwork / Chunai","defaultUnit":"sq_ft"},{"name":"Machinery","defaultUnit":"fixed"},
      {"name":"Excavation / compaction","defaultUnit":"fixed"},{"name":"Concrete / mixer","defaultUnit":"cu_ft"},
      {"name":"Plaster","defaultUnit":"sq_ft"},{"name":"Electrical / plumbing","defaultUnit":"fixed"},
      {"name":"Water boring","defaultUnit":"running_ft"},{"name":"General labour","defaultUnit":"day"}]'::jsonb);
    PERFORM seed_company_catalog(c, 'materials', '[
      {"name":"Cement","defaultUnit":"bag"},{"name":"Steel / Saria","defaultUnit":"tonne"},
      {"name":"Sand / Rait","defaultUnit":"cu_ft"},{"name":"Crush / Bajri","defaultUnit":"cu_ft"},
      {"name":"Bricks / blocks","defaultUnit":"qty"},{"name":"Binding wire","defaultUnit":"kg"},
      {"name":"Electrical items","defaultUnit":"qty"},{"name":"Plumbing items","defaultUnit":"qty"},
      {"name":"Tiles / marble","defaultUnit":"sq_ft"}]'::jsonb);
  END LOOP;
END $$;
--> statement-breakpoint
INSERT INTO role_permission (company_id, role_id, permission_key, project_scoped)
SELECT r.company_id, r.id, k.key, false FROM role r CROSS JOIN (VALUES ('team.manage'), ('supplier.manage')) AS k(key)
 WHERE r.system_key IN ('owner', 'accountant')
ON CONFLICT DO NOTHING;
