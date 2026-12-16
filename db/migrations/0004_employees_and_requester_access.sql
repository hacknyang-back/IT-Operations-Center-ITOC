CREATE TABLE "employees" (
	"id" serial PRIMARY KEY NOT NULL,
	"employee_no" "citext" NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"department_id" integer,
	"location_id" integer,
	"is_active" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employees_employee_no_unique" UNIQUE("employee_no")
);
--> statement-breakpoint
CREATE TABLE "requester_session_tickets" (
	"session_id" text NOT NULL,
	"ticket_id" bigint NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requester_session_tickets_session_id_ticket_id_pk" PRIMARY KEY("session_id","ticket_id")
);
--> statement-breakpoint
CREATE TABLE "requester_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"remember" boolean NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attachments" ALTER COLUMN "uploader_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_assets" ALTER COLUMN "linked_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_comments" ALTER COLUMN "author_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ALTER COLUMN "created_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD COLUMN "employee_id" integer;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "current_employee_id" integer;--> statement-breakpoint
ALTER TABLE "categories" ADD COLUMN "requires_identity_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ip_addresses" ADD COLUMN "owner_employee_id" integer;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD COLUMN "by_requester" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "requester_name" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "channel" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "client_ip" "inet";--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "submission_id" uuid;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "access_code_hash" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "identity_method" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "identity_verified_by" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "identity_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "employee_id" integer;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_departments_id_fk" FOREIGN KEY ("department_id") REFERENCES "public"."departments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employees" ADD CONSTRAINT "employees_location_id_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."locations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requester_session_tickets" ADD CONSTRAINT "requester_session_tickets_session_id_requester_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."requester_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requester_session_tickets" ADD CONSTRAINT "requester_session_tickets_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "employees_department_id_index" ON "employees" USING btree ("department_id");--> statement-breakpoint
CREATE INDEX "requester_session_tickets_ticket_id_index" ON "requester_session_tickets" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "requester_sessions_expires_at_index" ON "requester_sessions" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "asset_assignments" ADD CONSTRAINT "asset_assignments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assets" ADD CONSTRAINT "assets_current_employee_id_employees_id_fk" FOREIGN KEY ("current_employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ip_addresses" ADD CONSTRAINT "ip_addresses_owner_employee_id_employees_id_fk" FOREIGN KEY ("owner_employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_identity_verified_by_users_id_fk" FOREIGN KEY ("identity_verified_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_submission_unique" UNIQUE("submission_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_employee_unique" UNIQUE("employee_id");