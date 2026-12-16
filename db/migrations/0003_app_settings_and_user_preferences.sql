CREATE TABLE "app_settings" (
	"id" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"data_mode" text DEFAULT 'SAMPLE' NOT NULL,
	"auto_close_days" integer DEFAULT 7 NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_settings_single_row" CHECK ("app_settings"."id"),
	CONSTRAINT "app_settings_data_mode" CHECK ("app_settings"."data_mode" IN ('SAMPLE','LIVE')),
	CONSTRAINT "app_settings_auto_close_days" CHECK ("app_settings"."auto_close_days" > 0)
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "locale" text DEFAULT 'ko' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "theme" text DEFAULT 'system' NOT NULL;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_locale" CHECK ("users"."locale" IN ('ko','en'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_theme" CHECK ("users"."theme" IN ('system','light','dark'));--> statement-breakpoint
-- 설정은 항상 한 행이 존재한다. 운영 설치(Phase 6)에서 data_mode를 LIVE로 바꾼다.
INSERT INTO "app_settings" DEFAULT VALUES;
