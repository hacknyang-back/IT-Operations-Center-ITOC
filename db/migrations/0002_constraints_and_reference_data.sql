-- 검색 인덱스
CREATE INDEX tickets_search_trgm ON tickets USING gin ((title || ' ' || description) gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX assets_search_trgm ON assets USING gin
  ((asset_tag || ' ' || coalesce(hostname, '') || ' ' || model || ' ' || coalesce(serial_no, '')) gin_trgm_ops);
--> statement-breakpoint

-- 서브넷 겹침 금지
ALTER TABLE subnets ADD CONSTRAINT subnets_no_overlap EXCLUDE USING gist (cidr inet_ops WITH &&);
--> statement-breakpoint

-- IP가 서브넷 안에 있고 네트워크·브로드캐스트 주소가 아닌지. /31·/32에는 그 두 주소가 따로 없다.
CREATE FUNCTION subnet_accepts_ip(net cidr, ip inet) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT ip <<= net AND (masklen(net) >= 31 OR (host(ip) <> host(network(net)) AND host(ip) <> host(broadcast(net))))
$$;
--> statement-breakpoint
CREATE FUNCTION ip_in_subnet() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE net cidr;
BEGIN
  -- 서브넷 행을 잠가, 검사하는 사이에 CIDR이 바뀌는 경합을 막는다.
  SELECT cidr INTO net FROM subnets WHERE id = NEW.subnet_id FOR SHARE;
  IF NOT subnet_accepts_ip(net, NEW.address) THEN
    RAISE EXCEPTION '% is not a usable host address in %', NEW.address, net
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ip_in_subnet';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER ip_in_subnet BEFORE INSERT OR UPDATE OF address, subnet_id ON ip_addresses
  FOR EACH ROW EXECUTE FUNCTION ip_in_subnet();
--> statement-breakpoint
CREATE FUNCTION subnet_covers_ips() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM ip_addresses WHERE subnet_id = NEW.id AND NOT subnet_accepts_ip(NEW.cidr, address)) THEN
    RAISE EXCEPTION 'registered addresses fall outside %', NEW.cidr
      USING ERRCODE = 'check_violation', CONSTRAINT = 'subnet_covers_ips';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- AFTER여야 이 UPDATE가 행 잠금을 잡은 뒤의 최신 IP 목록을 본다.
CREATE TRIGGER subnet_covers_ips AFTER UPDATE OF cidr ON subnets
  FOR EACH ROW EXECUTE FUNCTION subnet_covers_ips();
--> statement-breakpoint

-- 감사 로그는 추가만 가능하다. 트리거는 소유자 계정의 실수까지 막는다.
CREATE FUNCTION audit_logs_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_append_only();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON audit_logs FROM itoc_app;
--> statement-breakpoint

-- 기준 데이터: 샘플 데이터 없이 설치한 운영 서버에서도 필요하다.
INSERT INTO sla_targets (priority, target_minutes) VALUES
  ('P1', 4 * 60), ('P2', 8 * 60), ('P3', 3 * 24 * 60), ('P4', 5 * 24 * 60);
--> statement-breakpoint
INSERT INTO categories (kind, code, name, default_priority, keywords, sort_order) VALUES
  ('REQUEST', 'PC', 'PC·노트북', 'P3', '{노트북,데스크톱,컴퓨터,PC,부팅,블루스크린,모니터,키보드,마우스,배터리,느려}', 10),
  ('REQUEST', 'NETWORK', '네트워크·VPN', 'P2', '{네트워크,인터넷,와이파이,무선,VPN,랜,접속,IP}', 20),
  ('REQUEST', 'SOFTWARE', '소프트웨어', 'P3', '{설치,프로그램,오피스,엑셀,라이선스,업데이트,오류}', 30),
  ('REQUEST', 'PRINTER', '프린터·복합기', 'P3', '{프린터,복합기,인쇄,출력,스캔,토너,용지}', 40),
  ('REQUEST', 'ACCOUNT', '계정·권한', 'P2', '{계정,비밀번호,로그인,권한,잠금,메일,공유폴더}', 50),
  ('REQUEST', 'ETC', '기타', 'P4', '{}', 90),
  ('INTERNAL', 'INSPECTION', '정기 점검', 'P3', '{점검,정기}', 110),
  ('INTERNAL', 'BACKUP_CHECK', '백업 검증', 'P3', '{백업,복원}', 120),
  ('INTERNAL', 'REPLACEMENT', '장비 교체', 'P3', '{교체,증설}', 130),
  ('INTERNAL', 'PREVENTIVE', '예방 작업', 'P4', '{패치,예방,정리}', 140),
  ('INTERNAL', 'INTERNAL_ETC', '기타 업무', 'P4', '{}', 190);
