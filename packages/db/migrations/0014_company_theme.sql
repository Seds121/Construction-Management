ALTER TABLE "app_user" ADD COLUMN "welcome_hidden" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app_user" ADD COLUMN "tour_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "logo_palette" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "theme_sidebar_color" text;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "theme_accent_color" text;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "theme_default" text DEFAULT 'company' NOT NULL;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "theme_user_switch" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "company_profile" ADD COLUMN "theme_pdf" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "company_profile" ADD CONSTRAINT "company_profile_theme_default_ck" CHECK (theme_default IN ('company', 'basic'));--> statement-breakpoint
-- Users record their own welcome-screen and tour choices (RLS limits updates to their own row).
GRANT UPDATE (welcome_hidden, tour_done_at) ON app_user TO seds_app;
