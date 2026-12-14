CREATE TABLE "quote_clause" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"section" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quote_item" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'work' NOT NULL,
	"unit" text,
	"calc_type" text DEFAULT 'qty_rate' NOT NULL,
	"default_rate" numeric(14, 2),
	"details" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quote_item_clause" (
	"company_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"clause_id" uuid NOT NULL,
	CONSTRAINT "quote_item_clause_item_id_clause_id_pk" PRIMARY KEY("item_id","clause_id")
);
--> statement-breakpoint
CREATE TABLE "quote_template" (
	"id" uuid PRIMARY KEY DEFAULT uuid_generate_v7() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"contract_type" text NOT NULL,
	"default_rate" numeric(14, 2),
	"base_description" text,
	"validity_days" integer,
	"payment_schedule" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quote_template_clause" (
	"company_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"clause_id" uuid NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "quote_template_clause_template_id_clause_id_pk" PRIMARY KEY("template_id","clause_id")
);
--> statement-breakpoint
CREATE TABLE "quote_template_item" (
	"company_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"qty" numeric(14, 3),
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "quote_template_item_template_id_item_id_pk" PRIMARY KEY("template_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "ai_quotation_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "base_description" text;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "sections" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "payment_schedule" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "quotation_line" ADD COLUMN "unit" text;--> statement-breakpoint
ALTER TABLE "quotation_line" ADD COLUMN "details" text;--> statement-breakpoint
ALTER TABLE "quote_clause" ADD CONSTRAINT "quote_clause_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_item" ADD CONSTRAINT "quote_item_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_item_clause" ADD CONSTRAINT "quote_item_clause_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_item_clause" ADD CONSTRAINT "quote_item_clause_item_id_quote_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."quote_item"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_item_clause" ADD CONSTRAINT "quote_item_clause_clause_id_quote_clause_id_fk" FOREIGN KEY ("clause_id") REFERENCES "public"."quote_clause"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template" ADD CONSTRAINT "quote_template_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template_clause" ADD CONSTRAINT "quote_template_clause_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template_clause" ADD CONSTRAINT "quote_template_clause_template_id_quote_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."quote_template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template_clause" ADD CONSTRAINT "quote_template_clause_clause_id_quote_clause_id_fk" FOREIGN KEY ("clause_id") REFERENCES "public"."quote_clause"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template_item" ADD CONSTRAINT "quote_template_item_company_id_company_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."company"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template_item" ADD CONSTRAINT "quote_template_item_template_id_quote_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."quote_template"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quote_template_item" ADD CONSTRAINT "quote_template_item_item_id_quote_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."quote_item"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quote_clause_company_title_uq" ON "quote_clause" USING btree ("company_id","section","title");--> statement-breakpoint
CREATE UNIQUE INDEX "quote_item_company_name_uq" ON "quote_item" USING btree ("company_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "quote_template_company_name_uq" ON "quote_template" USING btree ("company_id","name");--> statement-breakpoint
ALTER TABLE "quotation" ADD CONSTRAINT "quotation_template_id_quote_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."quote_template"("id") ON DELETE no action ON UPDATE no action;