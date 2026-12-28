-- 승인 요청과 막은 기록이 들어오면 IT팀 화면이 바로 새로 읽는다. ai_devices는 연락이 잦아 알리지 않는다.
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON ai_skills FOR EACH STATEMENT EXECUTE FUNCTION announce('ai');
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT ON ai_blocks FOR EACH STATEMENT EXECUTE FUNCTION announce('ai');
