CREATE TABLE "seats" (
	"id" serial PRIMARY KEY NOT NULL,
	"location_id" integer NOT NULL,
	"label" text NOT NULL,
	"x" integer NOT NULL,
	"y" integer NOT NULL,
	"employee_id" integer,
	"asset_id" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "seats_employee_unique" UNIQUE("employee_id"),
	CONSTRAINT "seats_asset_unique" UNIQUE("asset_id"),
	CONSTRAINT "seats_label_unique" UNIQUE("location_id","label"),
	CONSTRAINT "seats_cell_unique" UNIQUE("location_id","x","y"),
	CONSTRAINT "seats_in_grid" CHECK ("seats"."x" BETWEEN 0 AND 11 AND "seats"."y" BETWEEN 0 AND 9)
);
--> statement-breakpoint
CREATE TABLE "ticket_feedback" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ticket_id" bigint NOT NULL,
	"asked_by" integer NOT NULL,
	"asked_to" integer NOT NULL,
	"question" text NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_feedback_answer" CHECK (("ticket_feedback"."answer" IS NULL) = ("ticket_feedback"."answered_at" IS NULL)),
	CONSTRAINT "ticket_feedback_other" CHECK ("ticket_feedback"."asked_by" <> "ticket_feedback"."asked_to")
);
--> statement-breakpoint
CREATE TABLE "ticket_reads" (
	"user_id" integer NOT NULL,
	"ticket_id" bigint NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ticket_reads_user_id_ticket_id_pk" PRIMARY KEY("user_id","ticket_id")
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "auto_close_hours" integer DEFAULT 168 NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "detail" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "auto_close_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "seats" ADD CONSTRAINT "seats_asset_id_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_feedback" ADD CONSTRAINT "ticket_feedback_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_feedback" ADD CONSTRAINT "ticket_feedback_asked_by_users_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_feedback" ADD CONSTRAINT "ticket_feedback_asked_to_users_id_fk" FOREIGN KEY ("asked_to") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_reads" ADD CONSTRAINT "ticket_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_reads" ADD CONSTRAINT "ticket_reads_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ticket_feedback_ticket_id_index" ON "ticket_feedback" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "ticket_feedback_asked_to_answered_at_index" ON "ticket_feedback" USING btree ("asked_to","answered_at");--> statement-breakpoint
CREATE INDEX "ticket_feedback_asked_by_index" ON "ticket_feedback" USING btree ("asked_by");--> statement-breakpoint
CREATE INDEX "ticket_reads_ticket_id_index" ON "ticket_reads" USING btree ("ticket_id");--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_auto_close_hours" CHECK ("app_settings"."auto_close_hours" BETWEEN 1 AND 720);