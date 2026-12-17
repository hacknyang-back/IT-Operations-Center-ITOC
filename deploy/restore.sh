#!/usr/bin/env bash
# 백업을 별도 DB에 복원하고 표별 행 수와 첨부를 원본 기록과 비교한다. 운영 DB에는 쓰지 않는다.
# 사용법: sudo bash restore.sh <백업 폴더|latest> itoc_restore_<이름>
#   itoc_restore_check는 시험용이라 비교한 뒤 지운다. 다른 이름은 남겨 두어 실제 복구에 쓸 수 있다(docs/OPERATIONS.md).
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

[ $# -eq 2 ] || die "사용법: sudo bash restore.sh <백업 폴더|latest> itoc_restore_<이름>"
[[ $2 =~ ^itoc_restore_[a-z0-9_]+$ ]] || die "복원할 DB 이름은 itoc_restore_로 시작해야 합니다."
FROM=$1 DB=$2
[ "$FROM" != latest ] || FROM=$(find "$BACKUPS" -maxdepth 1 -type d -name '2*' | sort | tail -1)
[ -f "$FROM/db.dump" ] || die "백업이 없습니다: $FROM"
(cd "$FROM" && sha256sum --check --quiet --strict SHA256SUMS) || die "백업 파일이 손상되었습니다."

if [ -n "$(db_owner "$DB")" ]; then
  [ "$DB" = itoc_restore_check ] || die "DB $DB 가 이미 있습니다. 다른 이름을 쓰세요."
  psql_admin -c "DROP DATABASE $DB"
fi
create_prod_db "$DB"
(cd / && runuser -u postgres -- pg_restore --exit-on-error -d "$DB") <"$FROM/db.dump"

report=$BACKUPS/restore-$(date +%Y%m%d-%H%M%S).txt
rows=$(psql_admin -d "$DB" -c "$ROW_COUNTS")
files=$(psql_admin -d "$DB" -c 'select storage_key from attachments order by 1')
listed=$(tar --zstd -tf "$FROM/attachments.tar.zst")
missing=0
for key in $files; do grep -qF "$key" <<<"$listed" || missing=$((missing + 1)); done
{
  echo "복원 시험 $(date '+%F %T %Z') · 백업 $(basename "$FROM") → $DB"
  if diff <(printf '%s\n' "$rows") "$FROM/rows.tsv"; then
    echo "행 수: 일치 (표 $(wc -l <"$FROM/rows.tsv")개, $(awk -F'\t' '{n += $2} END {print n}' "$FROM/rows.tsv")행)"
  else
    echo "행 수: 불일치"
  fi
  echo "첨부: DB $(grep -c . <<<"$files" || true)개 중 $missing개가 백업에 없음"
} | tee "$report"
chmod 600 "$report"
[ "$DB" != itoc_restore_check ] || psql_admin -c "DROP DATABASE $DB"
if grep -q '불일치' "$report" || [ "$missing" != 0 ]; then die "복원 결과가 백업과 다릅니다: $report"; fi
echo "✔ 복원 확인: $report"
