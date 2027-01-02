#!/usr/bin/env bash
# 백업을 별도 DB에 복원하고 표별 행 수와 첨부를 원본 기록과 비교한다. 운영 DB에는 쓰지 않는다.
# 사용법: sudo bash restore.sh <백업 폴더|latest> itoc_restore_<이름>
#   itoc_restore_check는 시험용이라 비교한 뒤 지운다. 다른 이름은 남겨 두어 실제 복구에 쓸 수 있다(docs/OPERATIONS.md).
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"
umask 077

[ $# -eq 2 ] || die "사용법: sudo bash restore.sh <백업 폴더|latest> itoc_restore_<이름>"
[[ $2 =~ ^itoc_restore_[a-z0-9_]+$ ]] || die "복원할 DB 이름은 itoc_restore_로 시작해야 합니다."
FROM=$1 DB=$2
if [ "$FROM" = latest ]; then
  FROM=$(newest '2*')
  newer=$(newer_incomplete)
  [ -z "$newer" ] || info "latest는 완전한 백업만 고릅니다. 더 새로운 일부 실패 백업이 있습니다: $newer"
fi
[ -f "$FROM/db.dump" ] || die "백업이 없습니다: $FROM"
(cd "$FROM" && sha256sum db.dump rows.tsv attachments.tar.zst | cmp -s - SHA256SUMS) || die "백업 파일이 손상되었습니다."

if [ -n "$(db_owner "$DB")" ]; then
  [ "$DB" = itoc_restore_check ] || die "DB $DB 가 이미 있습니다. 다른 이름을 쓰세요."
  psql_admin -c "DROP DATABASE $DB"
fi
create_prod_db "$DB"
(cd / && runuser -u postgres -- pg_restore --exit-on-error -d "$DB") <"$FROM/db.dump"

report=$BACKUPS/restore-$(date +%Y%m%d-%H%M%S).txt
rows=$(psql_admin -d "$DB" -c "$ROW_COUNTS")
manifest=$(mktemp)
trap 'rm -f "$manifest"' EXIT
psql_admin -d "$DB" -c "$ATTACHMENT_ROWS" >"$manifest"
total=$(wc -l <"$manifest")
# 백업할 때부터 잘못된 것으로 적힌 첨부와, 이번에 새로 찾은 것을 구분한다.
known='' code=0
[ ! -f "$FROM/$FAILED" ] || known=$(cat "$FROM/$FAILED")
wrong=$(check_attachments "$FROM/attachments.tar.zst" "$manifest") || code=$?
if [ "$code" = 2 ]; then
  checked="첨부: 불일치 (묶음을 읽지 못함)"
elif [ "$wrong" != "$known" ]; then
  checked="첨부: 불일치 (DB ${total}개 중 $(grep -c . <<<"$wrong" || true)개가 잘못됨)"$'\n'$(show_failed - <<<"$wrong")
elif [ -n "$known" ]; then
  checked="첨부: 일부 실패한 백업. DB ${total}개 중 $(grep -c . <<<"$known")개는 백업할 때부터 잘못됨"$'\n'$(show_failed - <<<"$known")
else
  checked="첨부: DB ${total}개 경로·크기·SHA-256 일치"
fi
{
  echo "복원 시험 $(date '+%F %T %Z') · 백업 $(basename "$FROM") → $DB"
  if diff <(printf '%s\n' "$rows") "$FROM/rows.tsv"; then
    echo "행 수: 일치 (표 $(wc -l <"$FROM/rows.tsv")개, $(awk -F'\t' '{n += $2} END {print n}' "$FROM/rows.tsv")행)"
  else
    echo "행 수: 불일치"
  fi
  echo "$checked"
} | tee "$report"
chmod 600 "$report"
[ "$DB" != itoc_restore_check ] || psql_admin -c "DROP DATABASE $DB"
# 첨부만 다르면 실제 복구는 이어 간다. 여기서 멈추면 되돌린 DB에 옛 로그인과 끈 계정이 그대로 남는다. 맨 끝에서 실패로 알린다.
if grep -q '^행 수: 불일치' "$report" || { [ "$DB" = itoc_restore_check ] && grep -q '^첨부: 불일치' "$report"; }; then
  die "복원 결과가 백업과 다릅니다: $report"
fi

# 실제로 쓸 DB라면 백업한 뒤에 끊거나 바꾼 접근 권한이 되살아나지 않게 한다.
if [ "$DB" != itoc_restore_check ]; then
  psql_admin -d "$DB" -c 'DELETE FROM sessions' -c 'DELETE FROM requester_sessions'
  echo "로그인과 직원 브라우저의 기억: 모두 끊음" | tee -a "$report"
  if psql_admin -d itoc -c 'select 1 from users limit 1' >/dev/null 2>&1; then
    {
      echo 'BEGIN;'
      echo 'CREATE TEMP TABLE now_users (id int, login_id text, role text, is_active bool, password_hash text);'
      echo 'COPY now_users FROM STDIN;'
      psql_admin -d itoc -c 'COPY (SELECT id, login_id, role, is_active, password_hash FROM users) TO STDOUT'
      echo '\.'
      echo 'CREATE TEMP TABLE now_tickets (id bigint, ticket_no text, access_code_hash text);'
      echo 'COPY now_tickets FROM STDIN;'
      psql_admin -d itoc -c 'COPY (SELECT id, ticket_no, access_code_hash FROM tickets) TO STDOUT'
      echo '\.'
      cat <<'SQL'
UPDATE tickets t SET access_code_hash = n.access_code_hash FROM now_tickets n
 WHERE n.id = t.id AND n.ticket_no = t.ticket_no AND n.access_code_hash IS DISTINCT FROM t.access_code_hash;
WITH off AS (
  UPDATE users u SET is_active = false, version = u.version + 1 FROM now_users n
   WHERE n.id = u.id AND n.login_id = u.login_id::text AND u.is_active AND NOT n.is_active RETURNING u.login_id
) SELECT '지금 꺼져 있어 복원한 DB에서도 끈 계정: ' || coalesce(string_agg(login_id::text, ', ' ORDER BY login_id), '없음') FROM off;
SELECT '역할이나 비밀번호가 백업 때의 것으로 돌아간 계정(계정 관리에서 확인하고 비밀번호를 초기화): '
    || coalesce(string_agg(u.login_id::text, ', ' ORDER BY u.login_id), '없음')
  FROM users u JOIN now_users n ON n.id = u.id AND n.login_id = u.login_id::text
 WHERE u.is_active AND (n.role <> u.role::text OR n.password_hash <> u.password_hash);
COMMIT;
SQL
    } | psql_admin -d "$DB" | tee -a "$report"
  else
    echo "지금 DB를 읽지 못해 꺼 둔 계정과 바뀐 확인코드를 옮기지 못했습니다. 켜기 전에 계정 관리와 비교할 기록을 확인하세요." | tee -a "$report"
  fi
fi
if grep -q '^첨부: 불일치' "$report"; then die "DB $DB 는 복원했지만 첨부가 DB와 다릅니다. 위의 첨부를 확인하세요: $report"; fi
if [ -n "$known" ]; then
  echo "⚠ DB는 복원 확인. 위의 첨부는 이 백업에 온전히 들어 있지 않습니다: $report"
else
  echo "✔ 복원 확인: $report"
fi
