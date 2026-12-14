CREATE TABLE "attachment" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"uploaded_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_receipt" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"description" text,
	"attachment_id" uuid,
	"money_account_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_receipt_amount_ck" CHECK ("client_receipt"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "contract" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"quotation_id" uuid,
	"contract_type" text NOT NULL,
	"scope" text,
	"covered_area" numeric(14, 2),
	"rate" numeric(14, 2),
	"base_value" numeric(14, 2) NOT NULL,
	"extras_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"original_value" numeric(14, 2) NOT NULL,
	"signed_ref" text,
	"attachment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contract_value_ck" CHECK ("contract"."original_value" > 0)
);
--> statement-breakpoint
CREATE TABLE "contract_line" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"description" text NOT NULL,
	"calc_type" text,
	"area" numeric(14, 2),
	"qty" numeric(14, 3),
	"rate" numeric(14, 2),
	"amount" numeric(14, 2) NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "contract_line_amount_ck" CHECK ("contract_line"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "contract_variation" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"date" date NOT NULL,
	"description" text NOT NULL,
	"kind" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "contract_variation_amount_ck" CHECK ("contract_variation"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "customer" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"address" text,
	"notes" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_stage" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"contract_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sequence" integer NOT NULL,
	"percent" numeric(5, 2),
	"amount" numeric(14, 2) NOT NULL,
	"due_date" date,
	"became_due_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_stage_amount_ck" CHECK ("payment_stage"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"site_address" text,
	"status" text DEFAULT 'active' NOT NULL,
	"current_stage_id" uuid,
	"start_date" date,
	"expected_completion" date,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_assignment" (
	"company_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_assignment_company_id_user_id_project_id_pk" PRIMARY KEY("company_id","user_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "project_budget_line" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"category" text NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	CONSTRAINT "project_budget_amount_ck" CHECK ("project_budget_line"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "project_stage_log" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"date" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "quotation" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"supersedes_id" uuid,
	"customer_id" uuid NOT NULL,
	"location" text NOT NULL,
	"contract_type" text NOT NULL,
	"covered_area" numeric(14, 2),
	"rate" numeric(14, 2),
	"base_value" numeric(14, 2) NOT NULL,
	"extras_value" numeric(14, 2) DEFAULT '0' NOT NULL,
	"discount" numeric(14, 2) DEFAULT '0' NOT NULL,
	"total" numeric(14, 2) NOT NULL,
	"valid_until" date,
	"terms" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"sent_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotation_total_ck" CHECK ("quotation"."total" > 0)
);
--> statement-breakpoint
CREATE TABLE "quotation_line" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"description" text NOT NULL,
	"calc_type" text NOT NULL,
	"qty" numeric(14, 3),
	"rate" numeric(14, 2),
	"amount" numeric(14, 2) NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "quotation_line_amount_ck" CHECK ("quotation_line"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "receipt_allocation" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"payment_stage_id" uuid NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "receipt_allocation_amount_ck" CHECK ("receipt_allocation"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "stage_template" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sequence" integer NOT NULL,
	"status" text DEFAULT 'active' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "quotation_terms" text;--> statement-breakpoint
ALTER TABLE "attachment" ADD CONSTRAINT "attachment_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_receipt" ADD CONSTRAINT "client_receipt_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_quotation_id_quotation_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract" ADD CONSTRAINT "contract_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_line" ADD CONSTRAINT "contract_line_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_line" ADD CONSTRAINT "contract_line_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_variation" ADD CONSTRAINT "contract_variation_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "contract_variation" ADD CONSTRAINT "contract_variation_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_stage" ADD CONSTRAINT "payment_stage_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_stage" ADD CONSTRAINT "payment_stage_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_current_stage_id_stage_template_id_fk" FOREIGN KEY ("current_stage_id") REFERENCES "public"."stage_template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assignment" ADD CONSTRAINT "project_assignment_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assignment" ADD CONSTRAINT "project_assignment_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assignment" ADD CONSTRAINT "project_assignment_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_budget_line" ADD CONSTRAINT "project_budget_line_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_budget_line" ADD CONSTRAINT "project_budget_line_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_stage_log" ADD CONSTRAINT "project_stage_log_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_stage_log" ADD CONSTRAINT "project_stage_log_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_stage_log" ADD CONSTRAINT "project_stage_log_stage_id_stage_template_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."stage_template"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation" ADD CONSTRAINT "quotation_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation" ADD CONSTRAINT "quotation_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_line" ADD CONSTRAINT "quotation_line_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_line" ADD CONSTRAINT "quotation_line_quotation_id_quotation_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotation"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_allocation" ADD CONSTRAINT "receipt_allocation_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_allocation" ADD CONSTRAINT "receipt_allocation_receipt_id_client_receipt_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."client_receipt"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_allocation" ADD CONSTRAINT "receipt_allocation_payment_stage_id_payment_stage_id_fk" FOREIGN KEY ("payment_stage_id") REFERENCES "public"."payment_stage"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stage_template" ADD CONSTRAINT "stage_template_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_company_idx" ON "attachment" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "client_receipt_company_number_uq" ON "client_receipt" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "client_receipt_company_idem_uq" ON "client_receipt" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "client_receipt_entry_uq" ON "client_receipt" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "client_receipt_project_idx" ON "client_receipt" USING btree ("company_id","project_id","date");--> statement-breakpoint
CREATE INDEX "client_receipt_customer_idx" ON "client_receipt" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contract_project_uq" ON "contract" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contract_quotation_uq" ON "contract" USING btree ("quotation_id");--> statement-breakpoint
CREATE INDEX "contract_line_contract_idx" ON "contract_line" USING btree ("contract_id");--> statement-breakpoint
CREATE INDEX "contract_variation_contract_idx" ON "contract_variation" USING btree ("contract_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_company_code_uq" ON "customer" USING btree ("company_id","code");--> statement-breakpoint
CREATE INDEX "customer_company_name_idx" ON "customer" USING btree ("company_id","name");--> statement-breakpoint
CREATE INDEX "payment_stage_contract_idx" ON "payment_stage" USING btree ("contract_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_company_code_uq" ON "project" USING btree ("company_id","code");--> statement-breakpoint
CREATE INDEX "project_company_activity_idx" ON "project" USING btree ("company_id","last_activity_at");--> statement-breakpoint
CREATE INDEX "project_customer_idx" ON "project" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "project_assignment_project_idx" ON "project_assignment" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_budget_line_uq" ON "project_budget_line" USING btree ("project_id","category");--> statement-breakpoint
CREATE INDEX "project_stage_log_project_idx" ON "project_stage_log" USING btree ("company_id","project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_company_number_version_uq" ON "quotation" USING btree ("company_id","number","version");--> statement-breakpoint
CREATE UNIQUE INDEX "quotation_supersedes_uq" ON "quotation" USING btree ("supersedes_id");--> statement-breakpoint
CREATE INDEX "quotation_customer_idx" ON "quotation" USING btree ("company_id","customer_id");--> statement-breakpoint
CREATE INDEX "quotation_line_quotation_idx" ON "quotation_line" USING btree ("quotation_id");--> statement-breakpoint
CREATE INDEX "receipt_allocation_receipt_idx" ON "receipt_allocation" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "receipt_allocation_stage_idx" ON "receipt_allocation" USING btree ("payment_stage_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stage_template_company_name_uq" ON "stage_template" USING btree ("company_id","name");--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action;