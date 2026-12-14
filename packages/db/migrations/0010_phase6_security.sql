-- Quotation setup: grants, row-level security and same-company checks for the
-- work-item catalog, clause library and templates. Rows are archived, never deleted;
-- link rows are replaced as a set.

GRANT SELECT, INSERT, UPDATE ON quote_item, quote_clause, quote_template TO seds_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON quote_template_item, quote_template_clause, quote_item_clause TO seds_app;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'quote_item', 'quote_clause', 'quote_template', 'quote_template_item', 'quote_template_clause', 'quote_item_clause'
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
    ('quotation', 'template_id', 'quote_template'),
    ('quote_template_item', 'template_id', 'quote_template'),
    ('quote_template_item', 'item_id', 'quote_item'),
    ('quote_template_clause', 'template_id', 'quote_template'),
    ('quote_template_clause', 'clause_id', 'quote_clause'),
    ('quote_item_clause', 'item_id', 'quote_item'),
    ('quote_item_clause', 'clause_id', 'quote_clause')
  ) AS v(tbl, col, parent) LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF %I ON %I FOR EACH ROW EXECUTE FUNCTION same_company_check(%L, %L)',
      r.tbl || '_' || r.col || '_company', r.col, r.tbl, r.parent, r.col
    );
  END LOOP;
END $$;
--> statement-breakpoint
INSERT INTO role_permission (company_id, role_id, permission_key, project_scoped)
SELECT r.company_id, r.id, 'quotation.setup', false FROM role r
 WHERE r.system_key = 'owner'
ON CONFLICT DO NOTHING;
