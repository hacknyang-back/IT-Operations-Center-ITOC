CREATE TABLE "ai_blocks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"device_id" integer NOT NULL,
	"uid" uuid NOT NULL,
	"reason" text NOT NULL,
	"tool" text NOT NULL,
	"skill_name" text,
	"skill_hash" text,
	"occurred_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_blocks_uid_unique" UNIQUE("device_id","uid")
);
--> statement-breakpoint
CREATE TABLE "ai_devices" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"platform" text NOT NULL,
	"asset_id" integer,
	"token_hash" text NOT NULL,
	"guard_version" text,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_devices_name_unique" UNIQUE("name"),
	CONSTRAINT "ai_devices_token_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "ai_skills" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"hash" text NOT NULL,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"file_count" integer NOT NULL,
	"reasons" jsonb NOT NULL,
	"note" text,
	"requested_by" integer,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_skills_hash_unique" UNIQUE("hash"),
	CONSTRAINT "ai_skills_decided" CHECK ("ai_skills"."status" = 'PENDING' OR "ai_skills"."decided_by" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "ai_blocks" ADD CONSTRAINT "ai_blocks_device_id_ai_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."ai_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_devices" ADD CONSTRAINT "ai_devices_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_devices" ADD CONSTRAINT "ai_devices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_skills" ADD CONSTRAINT "ai_skills_requested_by_ai_devices_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."ai_devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_skills" ADD CONSTRAINT "ai_skills_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_blocks_received_at_index" ON "ai_blocks" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "ai_blocks_device_id_received_at_index" ON "ai_blocks" USING btree ("device_id","received_at");--> statement-breakpoint
CREATE INDEX "ai_skills_status_index" ON "ai_skills" USING btree ("status");