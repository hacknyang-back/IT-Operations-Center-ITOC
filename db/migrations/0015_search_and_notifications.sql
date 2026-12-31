-- 제목·본문과 요청번호를 OR로 검색한다. 양쪽에 인덱스가 있어야 BitmapOr로 좁힐 수 있다.
CREATE INDEX tickets_number_trgm ON tickets USING gin (ticket_no gin_trgm_ops);
--> statement-breakpoint
-- 최근 50건과 읽지 않은 알림 수는 사용자별로 따로 찾는다.
CREATE INDEX notifications_latest ON notifications (user_id, id DESC);
--> statement-breakpoint
CREATE INDEX notifications_unread ON notifications (user_id, ticket_id) WHERE read_at IS NULL;
