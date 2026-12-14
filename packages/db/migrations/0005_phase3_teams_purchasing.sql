CREATE TABLE "material" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"default_unit" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "material_transfer" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"from_project_id" uuid NOT NULL,
	"to_project_id" uuid NOT NULL,
	"purchase_line_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"unit" text NOT NULL,
	"unit_cost" numeric(14, 2) NOT NULL,
	"value" numeric(14, 2) NOT NULL,
	"date" date NOT NULL,
	"remarks" text,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "material_transfer_projects_ck" CHECK ("material_transfer"."from_project_id" <> "material_transfer"."to_project_id"),
	CONSTRAINT "material_transfer_ck" CHECK ("material_transfer"."qty" > 0 and "material_transfer"."value" > 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_invoice" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"date" date NOT NULL,
	"invoice_ref" text,
	"delivery_charge" numeric(14, 2) DEFAULT '0' NOT NULL,
	"subtotal" numeric(14, 2) NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"paid_now" numeric(14, 2) DEFAULT '0' NOT NULL,
	"method" text,
	"money_account_id" uuid,
	"attachment_id" uuid,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_invoice_total_ck" CHECK ("purchase_invoice"."total" > 0 and "purchase_invoice"."paid_now" >= 0 and "purchase_invoice"."paid_now" <= "purchase_invoice"."total")
);
--> statement-breakpoint
CREATE TABLE "purchase_line" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"material_id" uuid NOT NULL,
	"unit" text NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"unit_rate" numeric(14, 2) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "purchase_line_ck" CHECK ("purchase_line"."qty" > 0 and "purchase_line"."unit_rate" > 0 and "purchase_line"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_return" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"purchase_line_id" uuid NOT NULL,
	"date" date NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"reason" text NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_return_ck" CHECK ("purchase_return"."qty" > 0 and "purchase_return"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'material' NOT NULL,
	"phone" text,
	"address" text,
	"bank_details" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "supplier_payment" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"money_account_id" uuid NOT NULL,
	"attachment_id" uuid,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_payment_amount_ck" CHECK ("supplier_payment"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "supplier_payment_allocation" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"journal_entry_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_payment_allocation_amount_ck" CHECK ("supplier_payment_allocation"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "team" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category_id" uuid,
	"leader" text,
	"phone" text,
	"address" text,
	"bank_details" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_payment" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"team_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"assignment_id" uuid,
	"date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"applied_to_payable" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"work_reference" text,
	"money_account_id" uuid NOT NULL,
	"attachment_id" uuid,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_payment_amount_ck" CHECK ("team_payment"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "trade_category" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"default_unit" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_assignment" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"category_id" uuid,
	"unit" text NOT NULL,
	"rate" numeric(14, 2),
	"estimated_qty" numeric(14, 3),
	"scope" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "work_measurement" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"date" date NOT NULL,
	"qty" numeric(14, 3),
	"amount" numeric(14, 2) NOT NULL,
	"description" text,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_measurement_amount_ck" CHECK ("work_measurement"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "material" ADD CONSTRAINT "material_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_from_project_id_project_id_fk" FOREIGN KEY ("from_project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_to_project_id_project_id_fk" FOREIGN KEY ("to_project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_purchase_line_id_purchase_line_id_fk" FOREIGN KEY ("purchase_line_id") REFERENCES "public"."purchase_line"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_transfer" ADD CONSTRAINT "material_transfer_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_invoice" ADD CONSTRAINT "purchase_invoice_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_invoice_id_purchase_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."purchase_invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_material_id_material_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."material"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_invoice_id_purchase_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."purchase_invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_purchase_line_id_purchase_line_id_fk" FOREIGN KEY ("purchase_line_id") REFERENCES "public"."purchase_line"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_return" ADD CONSTRAINT "purchase_return_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier" ADD CONSTRAINT "supplier_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment" ADD CONSTRAINT "supplier_payment_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_payment_id_supplier_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."supplier_payment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_invoice_id_purchase_invoice_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."purchase_invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_payment_allocation" ADD CONSTRAINT "supplier_payment_allocation_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team" ADD CONSTRAINT "team_category_id_trade_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."trade_category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_assignment_id_work_assignment_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."work_assignment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_payment" ADD CONSTRAINT "team_payment_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trade_category" ADD CONSTRAINT "trade_category_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_assignment" ADD CONSTRAINT "work_assignment_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_assignment" ADD CONSTRAINT "work_assignment_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_assignment" ADD CONSTRAINT "work_assignment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_assignment" ADD CONSTRAINT "work_assignment_category_id_trade_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."trade_category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_measurement" ADD CONSTRAINT "work_measurement_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_measurement" ADD CONSTRAINT "work_measurement_assignment_id_work_assignment_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."work_assignment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_measurement" ADD CONSTRAINT "work_measurement_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_measurement" ADD CONSTRAINT "work_measurement_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "material_company_name_uq" ON "material" USING btree ("company_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "material_transfer_company_number_uq" ON "material_transfer" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "material_transfer_company_idem_uq" ON "material_transfer" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "material_transfer_entry_uq" ON "material_transfer" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "material_transfer_line_idx" ON "material_transfer" USING btree ("purchase_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_invoice_company_number_uq" ON "purchase_invoice" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_invoice_company_idem_uq" ON "purchase_invoice" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_invoice_entry_uq" ON "purchase_invoice" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "purchase_invoice_supplier_idx" ON "purchase_invoice" USING btree ("company_id","supplier_id");--> statement-breakpoint
CREATE INDEX "purchase_invoice_project_idx" ON "purchase_invoice" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE INDEX "purchase_line_invoice_idx" ON "purchase_line" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "purchase_line_material_idx" ON "purchase_line" USING btree ("company_id","material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_return_company_idem_uq" ON "purchase_return" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_return_entry_uq" ON "purchase_return" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "purchase_return_line_idx" ON "purchase_return" USING btree ("purchase_line_id");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_company_code_uq" ON "supplier" USING btree ("company_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payment_company_number_uq" ON "supplier_payment" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payment_company_idem_uq" ON "supplier_payment" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "supplier_payment_entry_uq" ON "supplier_payment" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "supplier_payment_supplier_idx" ON "supplier_payment" USING btree ("company_id","supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_payment_allocation_payment_idx" ON "supplier_payment_allocation" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "supplier_payment_allocation_invoice_idx" ON "supplier_payment_allocation" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_company_code_uq" ON "team" USING btree ("company_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "team_payment_company_number_uq" ON "team_payment" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "team_payment_company_idem_uq" ON "team_payment" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "team_payment_entry_uq" ON "team_payment" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "team_payment_team_idx" ON "team_payment" USING btree ("company_id","team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trade_category_company_name_uq" ON "trade_category" USING btree ("company_id","name");--> statement-breakpoint
CREATE INDEX "work_assignment_team_idx" ON "work_assignment" USING btree ("company_id","team_id");--> statement-breakpoint
CREATE INDEX "work_assignment_project_idx" ON "work_assignment" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_measurement_company_idem_uq" ON "work_measurement" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "work_measurement_entry_uq" ON "work_measurement" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "work_measurement_assignment_idx" ON "work_measurement" USING btree ("assignment_id");--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_team_id_team_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."team"("id") ON DELETE no action ON UPDATE no action;