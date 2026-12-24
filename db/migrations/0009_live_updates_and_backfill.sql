-- 1.1에서 올라온 자료를 1.2의 규칙에 맞춘다. 지우는 것은 없다.

-- 자동 종결: 요청마다 종결할 시각을 정해 둔다. 설정을 바꿔도 이미 기다리던 요청의 시각은 그대로다.
UPDATE app_settings SET auto_close_hours = least(auto_close_days * 24, 720);
--> statement-breakpoint
UPDATE tickets SET auto_close_at = resolved_at + make_interval(days => (SELECT auto_close_days FROM app_settings))
  WHERE kind = 'REQUEST' AND status = 'RESOLVED';
--> statement-breakpoint
-- 트리거로 정해야 1.1로 되돌려 쓰는 동안 바뀐 상태에도 시각이 맞는다.
CREATE FUNCTION set_auto_close_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.auto_close_at := CASE WHEN NEW.kind = 'REQUEST' AND NEW.status = 'RESOLVED'
    THEN coalesce(NEW.resolved_at, now()) + make_interval(hours => (SELECT auto_close_hours FROM app_settings))
  END;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER set_auto_close_at_on_insert BEFORE INSERT ON tickets
  FOR EACH ROW EXECUTE FUNCTION set_auto_close_at();
--> statement-breakpoint
CREATE TRIGGER set_auto_close_at_on_status BEFORE UPDATE OF status, resolved_at ON tickets
  FOR EACH ROW WHEN ((OLD.status, OLD.resolved_at) IS DISTINCT FROM (NEW.status, NEW.resolved_at))
  EXECUTE FUNCTION set_auto_close_at();
--> statement-breakpoint

-- 올리기 전의 메시지는 읽은 것으로 본다. 그러지 않으면 첫날 맡은 요청마다 안 읽음이 붙는다.
INSERT INTO ticket_reads (user_id, ticket_id, read_at)
  SELECT assignee_id, id, now() FROM tickets WHERE assignee_id IS NOT NULL;
--> statement-breakpoint

-- 바뀐 것을 API에 알린다. 커밋된 변경만, 어떤 길로 바뀌었든 전해진다. 내용은 싣지 않고 무엇이 바뀌었는지만 적는다.
CREATE FUNCTION announce() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('itoc_changes', TG_ARGV[0]);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON tickets FOR EACH STATEMENT EXECUTE FUNCTION announce('tickets');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON ticket_comments FOR EACH STATEMENT EXECUTE FUNCTION announce('tickets');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON ticket_feedback FOR EACH STATEMENT EXECUTE FUNCTION announce('tickets');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON ticket_assets FOR EACH STATEMENT EXECUTE FUNCTION announce('tickets');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON attachments FOR EACH STATEMENT EXECUTE FUNCTION announce('tickets');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON work_logs FOR EACH STATEMENT EXECUTE FUNCTION announce('tickets');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON seats FOR EACH STATEMENT EXECUTE FUNCTION announce('seats');
--> statement-breakpoint

-- 받을 사람이 정해진 변경. 'user:번호'는 알림, 'session:번호'는 로그인이나 권한이 바뀐 사람이다.
CREATE FUNCTION announce_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('itoc_changes', TG_ARGV[0] || ':' ||
    CASE WHEN TG_TABLE_NAME = 'users' THEN to_jsonb(NEW)->>'id'
         ELSE coalesce(to_jsonb(NEW), to_jsonb(OLD))->>'user_id' END);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION announce_user('user');
--> statement-breakpoint
CREATE TRIGGER announce AFTER DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION announce_user('session');
--> statement-breakpoint
CREATE TRIGGER announce AFTER UPDATE OF role, is_active, must_change_password ON users
  FOR EACH ROW EXECUTE FUNCTION announce_user('session');
--> statement-breakpoint

-- 'request:번호'는 직원 화면에 가는 신호다. 직원이 볼 수 있는 것이 바뀌었을 때만 보낸다.
-- 내부 메모·동료에게 묻기·작업 기록·우선순위로 신호가 가면 안에서 무슨 일이 있었는지 짐작하게 된다.
CREATE FUNCTION announce_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := coalesce(to_jsonb(NEW), to_jsonb(OLD));
BEGIN
  IF TG_TABLE_NAME = 'ticket_comments' AND (changed->>'is_internal')::boolean THEN RETURN NULL; END IF;
  IF TG_TABLE_NAME = 'attachments' AND changed->>'work_log_id' IS NOT NULL THEN RETURN NULL; END IF;
  PERFORM pg_notify('itoc_changes', 'request:' ||
    (changed->>CASE WHEN TG_TABLE_NAME = 'tickets' THEN 'id' ELSE 'ticket_id' END));
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER announce_request AFTER UPDATE ON tickets FOR EACH ROW
  WHEN ((OLD.status, OLD.assignee_id, OLD.resolution_summary) IS DISTINCT FROM (NEW.status, NEW.assignee_id, NEW.resolution_summary))
  EXECUTE FUNCTION announce_request();
--> statement-breakpoint
CREATE TRIGGER announce_request AFTER INSERT OR DELETE ON ticket_comments FOR EACH ROW EXECUTE FUNCTION announce_request();
--> statement-breakpoint
CREATE TRIGGER announce_request AFTER INSERT OR DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION announce_request();
--> statement-breakpoint
CREATE TRIGGER announce_request AFTER DELETE ON requester_session_tickets FOR EACH ROW EXECUTE FUNCTION announce_request();
