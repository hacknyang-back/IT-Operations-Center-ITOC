ALTER TABLE "users" DROP CONSTRAINT "users_employee_no_unique";
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_email_unique";
--> statement-breakpoint
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_requester_by_kind";
--> statement-breakpoint
ALTER TABLE "asset_assignments" DROP CONSTRAINT "asset_assignments_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "assets" DROP CONSTRAINT "assets_current_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_actor_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "ip_addresses" DROP CONSTRAINT "ip_addresses_owner_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "tickets" DROP CONSTRAINT "tickets_requester_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_department_id_departments_id_fk";
--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT "users_location_id_locations_id_fk";
--> statement-breakpoint
DROP INDEX "asset_assignments_user_id_index";
--> statement-breakpoint
DROP INDEX "assets_current_user_id_index";
--> statement-breakpoint
ALTER TABLE "audit_logs" ALTER COLUMN "actor_role" SET DATA TYPE text;
--> statement-breakpoint
-- 기존 데이터를 옮긴다. 모든 사용자를 직원 대장으로 복사하고(id를 그대로 쓴다) 로그인 계정은 IT팀만 남긴다.
INSERT INTO employees (id, employee_no, name, phone, department_id, location_id, is_active, created_at, updated_at)
  SELECT id, employee_no, name, phone, department_id, location_id, is_active, created_at, updated_at FROM users;
--> statement-breakpoint
SELECT setval(pg_get_serial_sequence('employees', 'id'), coalesce(max(id), 0) + 1, false) FROM employees;
--> statement-breakpoint
UPDATE assets SET current_employee_id = current_user_id;
--> statement-breakpoint
UPDATE asset_assignments SET employee_id = user_id;
--> statement-breakpoint
UPDATE ip_addresses SET owner_employee_id = owner_user_id;
--> statement-breakpoint
UPDATE users SET employee_id = id WHERE role <> 'EMPLOYEE';
--> statement-breakpoint
UPDATE tickets t SET
  requester_name = (SELECT name FROM employees e WHERE e.id = t.requester_id),
  channel = CASE WHEN u.role = 'EMPLOYEE' THEN 'PORTAL' ELSE 'PHONE' END,
  created_by = CASE WHEN u.role = 'EMPLOYEE' THEN NULL ELSE t.created_by END
FROM users u WHERE u.id = t.created_by AND t.kind = 'REQUEST';
--> statement-breakpoint
UPDATE ticket_events SET actor_id = NULL, by_requester = true WHERE actor_id IN (SELECT id FROM users WHERE role = 'EMPLOYEE');
--> statement-breakpoint
UPDATE ticket_comments SET author_id = NULL WHERE author_id IN (SELECT id FROM users WHERE role = 'EMPLOYEE');
--> statement-breakpoint
UPDATE attachments SET uploader_id = NULL WHERE uploader_id IN (SELECT id FROM users WHERE role = 'EMPLOYEE');
--> statement-breakpoint
UPDATE ticket_assets SET linked_by = NULL WHERE linked_by IN (SELECT id FROM users WHERE role = 'EMPLOYEE');
--> statement-breakpoint
DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE role = 'EMPLOYEE');
--> statement-breakpoint
DELETE FROM users WHERE role = 'EMPLOYEE';
--> statement-breakpoint
UPDATE categories SET requires_identity_check = true WHERE code = 'ACCOUNT';
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE text;
--> statement-breakpoint
DROP TYPE "public"."user_role";
--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('AGENT', 'LEAD', 'ADMIN');
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "role" SET DATA TYPE "public"."user_role" USING "role"::"public"."user_role";
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_requester_id_employees_id_fk" FOREIGN KEY ("requester_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "asset_assignments_employee_id_index" ON "asset_assignments" USING btree ("employee_id");
--> statement-breakpoint
CREATE INDEX "assets_current_employee_id_index" ON "assets" USING btree ("current_employee_id");
--> statement-breakpoint
ALTER TABLE "asset_assignments" DROP COLUMN "user_id";
--> statement-breakpoint
ALTER TABLE "assets" DROP COLUMN "current_user_id";
--> statement-breakpoint
ALTER TABLE "ip_addresses" DROP COLUMN "owner_user_id";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "employee_no";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "email";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "phone";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "department_id";
--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "location_id";
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_channel_by_kind" CHECK (("tickets"."kind" = 'REQUEST') = ("tickets"."channel" IS NOT NULL) AND ("tickets"."created_by" IS NOT NULL OR "tickets"."channel" = 'PORTAL'));
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_channel" CHECK ("tickets"."channel" IN ('PORTAL','PHONE','IN_PERSON'));
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_identity_complete" CHECK (num_nonnulls("tickets"."identity_method", "tickets"."identity_verified_by", "tickets"."identity_verified_at") IN (0, 3));
--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_requester_by_kind" CHECK (("tickets"."kind" = 'REQUEST') = ("tickets"."requester_name" IS NOT NULL) AND ("tickets"."kind" = 'REQUEST' OR "tickets"."requester_id" IS NULL));
