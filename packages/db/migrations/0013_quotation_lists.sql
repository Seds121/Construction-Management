ALTER TABLE "quotation" ADD COLUMN "included_in_rate" text;--> statement-breakpoint
ALTER TABLE "quotation" ADD COLUMN "extra_items" text;--> statement-breakpoint
ALTER TABLE "quote_template" ADD COLUMN "included_in_rate" text;--> statement-breakpoint
ALTER TABLE "quote_template" ADD COLUMN "extra_items" text;