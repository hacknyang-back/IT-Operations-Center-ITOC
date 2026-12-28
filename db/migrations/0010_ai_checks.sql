CREATE TABLE "ai_check_codes" (
	"id" text PRIMARY KEY NOT NULL,
	"platform" text NOT NULL,
	"client_ip" "inet" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_checks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"digest" text NOT NULL,
	"platform" text NOT NULL,
	"program_version" text NOT NULL,
	"pc_name" text NOT NULL,
	"client_ip" "inet",
	"verdict" text NOT NULL,
	"items" jsonb NOT NULL,
	"skills" jsonb NOT NULL,
	"asset_id" integer,
	"linked_by" text,
	"danger_key" text,
	"ticket_id" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_checks_code_unique" UNIQUE("code_hash"),
	CONSTRAINT "ai_checks_link" CHECK (("ai_checks"."asset_id" IS NULL) = ("ai_checks"."linked_by" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "help_phone" text;--> statement-breakpoint
ALTER TABLE "ai_checks" ADD CONSTRAINT "ai_checks_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_checks" ADD CONSTRAINT "ai_checks_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_check_codes_created_at_index" ON "ai_check_codes" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_check_codes_client_ip_created_at_index" ON "ai_check_codes" USING btree ("client_ip","created_at");--> statement-breakpoint
CREATE INDEX "ai_checks_asset_id_created_at_index" ON "ai_checks" USING btree ("asset_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_checks_created_at_index" ON "ai_checks" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_checks_danger_key_index" ON "ai_checks" USING btree ("danger_key");