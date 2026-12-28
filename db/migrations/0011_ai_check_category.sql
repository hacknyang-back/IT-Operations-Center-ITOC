-- 사고 신고와 점검에서 나온 위험이 들어갈 유형. 낱말은 비워 둔다. "AI"로 고르면 다른 요청이 섞인다.
INSERT INTO categories (kind, code, name, default_priority, keywords, sort_order) VALUES
  ('REQUEST', 'AI_SECURITY', 'AI 보안 사고', 'P1', '{}', 60);
--> statement-breakpoint
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON ai_checks FOR EACH STATEMENT EXECUTE FUNCTION announce('ai');
