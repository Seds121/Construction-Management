CREATE TABLE "employee" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"designation" text,
	"phone" text,
	"joining_date" date,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employee_salary" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"effective_month" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employee_salary_amount_ck" CHECK ("employee_salary"."amount" > 0),
	CONSTRAINT "employee_salary_month_ck" CHECK (extract(day from "employee_salary"."effective_month") = 1)
);
--> statement-breakpoint
CREATE TABLE "expense" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"category_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"description" text NOT NULL,
	"allocation" text NOT NULL,
	"project_id" uuid,
	"money_account_id" uuid NOT NULL,
	"attachment_id" uuid,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_amount_ck" CHECK ("expense"."amount" > 0),
	CONSTRAINT "expense_allocation_ck" CHECK (("expense"."allocation" = 'project') = ("expense"."project_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "expense_category" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_transaction" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"kind" text NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"description" text,
	"money_account_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "owner_transaction_amount_ck" CHECK ("owner_transaction"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "salary_obligation" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"month" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_obligation_amount_ck" CHECK ("salary_obligation"."amount" > 0),
	CONSTRAINT "salary_obligation_month_ck" CHECK (extract(day from "salary_obligation"."month") = 1)
);
--> statement-breakpoint
CREATE TABLE "salary_payment" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"number" text NOT NULL,
	"employee_id" uuid NOT NULL,
	"obligation_id" uuid NOT NULL,
	"date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" text NOT NULL,
	"reference" text,
	"money_account_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"reversal_entry_id" uuid,
	"idempotency_key" text NOT NULL,
	"entered_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "salary_payment_amount_ck" CHECK ("salary_payment"."amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "employee" ADD CONSTRAINT "employee_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_salary" ADD CONSTRAINT "employee_salary_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employee_salary" ADD CONSTRAINT "employee_salary_employee_id_employee_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_category_id_expense_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."expense_category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_attachment_id_attachment_id_fk" FOREIGN KEY ("attachment_id") REFERENCES "public"."attachment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense" ADD CONSTRAINT "expense_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_category" ADD CONSTRAINT "expense_category_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_transaction" ADD CONSTRAINT "owner_transaction_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_transaction" ADD CONSTRAINT "owner_transaction_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_transaction" ADD CONSTRAINT "owner_transaction_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "owner_transaction" ADD CONSTRAINT "owner_transaction_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_obligation" ADD CONSTRAINT "salary_obligation_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_obligation" ADD CONSTRAINT "salary_obligation_employee_id_employee_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_obligation" ADD CONSTRAINT "salary_obligation_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_obligation" ADD CONSTRAINT "salary_obligation_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payment" ADD CONSTRAINT "salary_payment_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payment" ADD CONSTRAINT "salary_payment_employee_id_employee_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payment" ADD CONSTRAINT "salary_payment_obligation_id_salary_obligation_id_fk" FOREIGN KEY ("obligation_id") REFERENCES "public"."salary_obligation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payment" ADD CONSTRAINT "salary_payment_money_account_id_money_account_id_fk" FOREIGN KEY ("money_account_id") REFERENCES "public"."money_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payment" ADD CONSTRAINT "salary_payment_journal_entry_id_journal_entry_id_fk" FOREIGN KEY ("journal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_payment" ADD CONSTRAINT "salary_payment_reversal_entry_id_journal_entry_id_fk" FOREIGN KEY ("reversal_entry_id") REFERENCES "public"."journal_entry"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employee_company_code_uq" ON "employee" USING btree ("company_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "employee_salary_month_uq" ON "employee_salary" USING btree ("employee_id","effective_month");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_company_number_uq" ON "expense" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_company_idem_uq" ON "expense" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_entry_uq" ON "expense" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "expense_company_date_idx" ON "expense" USING btree ("company_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "expense_category_company_name_uq" ON "expense_category" USING btree ("company_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "owner_transaction_company_number_uq" ON "owner_transaction" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "owner_transaction_company_idem_uq" ON "owner_transaction" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "owner_transaction_entry_uq" ON "owner_transaction" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_obligation_posted_uq" ON "salary_obligation" USING btree ("employee_id","month") WHERE status = 'posted';--> statement-breakpoint
CREATE UNIQUE INDEX "salary_obligation_company_idem_uq" ON "salary_obligation" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_obligation_entry_uq" ON "salary_obligation" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "salary_obligation_month_idx" ON "salary_obligation" USING btree ("company_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_payment_company_number_uq" ON "salary_payment" USING btree ("company_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_payment_company_idem_uq" ON "salary_payment" USING btree ("company_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "salary_payment_entry_uq" ON "salary_payment" USING btree ("journal_entry_id");--> statement-breakpoint
CREATE INDEX "salary_payment_obligation_idx" ON "salary_payment" USING btree ("obligation_id");--> statement-breakpoint
ALTER TABLE "journal_line" ADD CONSTRAINT "journal_line_employee_id_employee_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employee"("id") ON DELETE no action ON UPDATE no action;