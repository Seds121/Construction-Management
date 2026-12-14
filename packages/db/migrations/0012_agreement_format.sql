ALTER TABLE "company_profile" ADD COLUMN "agreement_party" text;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "signatory_name" text;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "signatory_cnic" text;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "signatory_phone" text;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "quote_starter_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "relation" text;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN "cnic" text;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "floors" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "document_kind" text DEFAULT 'quotation' NOT NULL;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "document_title" text;--> statement-breakpoint
ALTER TABLE "quote_clause" ADD COLUMN "level" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_clause" ADD COLUMN "style" text DEFAULT 'paragraph' NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_template" ADD COLUMN "floors" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_template" ADD COLUMN "document_kind" text DEFAULT 'quotation' NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_template" ADD COLUMN "document_title" text;