#!/usr/bin/env bash
# DB와 첨부를 /var/backups/itoc/<시각>에 백업하고 14일이 지난 것을 지운다.
# 잘못된 첨부가 있으면 DB와 멀쩡한 첨부를 incomplete-<시각>에 남기고, 잘못된 첨부를 적고, 3으로 끝난다.
# itoc-backup.service가 실행한다(접속 정보는 /etc/itoc/backup.env의 PG* 환경변수). 직접 실행: sudo systemctl start itoc-backup
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"
umask 077

[ -n "${PGPASSWORD:-}" ] || die "직접 실행하지 말고 sudo systemctl start itoc-backup을 쓰세요."
# 백업이 디스크를 채워 DB까지 멈추지 않게 한다. 압축하기 전 크기로 넉넉하게 잡는다.
files=$({ du -sm "$VAR/attachments" || true; } | cut -f1) # 읽지 못하는 파일이 있어도 DB는 백업한다.
db=$(psql -X -v ON_ERROR_STOP=1 -qtA -c 'select pg_database_size(current_database()) / 1048576')
need=$((${files:-0} + db))
free=$(df -BM --output=avail "$BACKUPS" | tail -1 | tr -dc 0-9)
[ "$free" -ge $((need + 2048)) ] ||
  die "디스크 여유가 ${free}MB라 백업하지 않습니다(백업에 최대 ${need}MB, 그 밖에 2GB를 남겨야 함). 오래된 릴리스나 백업을 옮기거나 디스크를 늘리세요."

name=$(date +%Y%m%d-%H%M%S)
DIR=$BACKUPS/.partial-$name
export DIR
mkdir "$DIR"
trap 'rm -rf "$DIR"' EXIT

# 행 수를 pg_dump와 같은 스냅샷에서 세야 복원 결과와 정확히 비교할 수 있다.
psql -X -v ON_ERROR_STOP=1 -qtA <<SQL
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() AS snapshot \gset
\setenv SNAPSHOT :snapshot
\! pg_dump -Fc --snapshot="\$SNAPSHOT" -f "\$DIR/db.dump"
\if :SHELL_ERROR
  DO 'BEGIN RAISE EXCEPTION ''pg_dump 실패''; END';
\endif
\o $DIR/rows.tsv
$ROW_COUNTS;
\o $DIR/attachments.tsv
$ATTACHMENT_ROWS;
COMMIT;
SQL
# 첨부는 DB보다 나중에 담는다. 그래야 DB에 있는 첨부가 빠지지 않는다.
# 첨부의 이름 규칙에 맞는 것만 담고, 관계없는 파일은 세기만 한다.
# 담는 동안 첨부가 바뀌면 tar가 1로 끝난다. 읽지 못하거나 사라진 파일은 건너뛴다. 빠진 것은 묶음을 다시 읽어 찾는다.
ours='attachments(/[a-zA-Z0-9_-]{2}(/[a-zA-Z0-9_-]+)?)?'
in_files() { (cd "$VAR" && find attachments -regextype posix-extended "$@") || true; }
in_files -regex "$ours" \( -type d -o -type f \) -print0 |
  tar -C "$VAR" --zstd -cf "$DIR/attachments.tar.zst" --no-recursion --ignore-failed-read --null -T - ||
  [ $? -eq 1 ] || die "첨부를 담지 못했습니다."
others=$(in_files ! -type d ! \( -type f -regex "$ours" \) -printf . | wc -c)
[ "$others" -eq 0 ] || info "첨부가 아닌 파일 ${others}개는 담지 않았습니다: $VAR/attachments"
code=0
wrong=$(check_attachments "$DIR/attachments.tar.zst" "$DIR/attachments.tsv") || code=$?
[ "$code" != 2 ] || die "담은 첨부를 다시 읽지 못해 백업을 남기지 않습니다."
total=$(wc -l <"$DIR/attachments.tsv")
if [ "$code" != 0 ]; then
  printf '%s\n' "$wrong" >"$DIR/$FAILED"
  name=incomplete-$name
fi
rm "$DIR/attachments.tsv"
(cd "$DIR" && sha256sum db.dump rows.tsv attachments.tar.zst >SHA256SUMS)
mv -T "$DIR" "$BACKUPS/$name"
info "백업 $BACKUPS/$name ($(du -sh "$BACKUPS/$name" | cut -f1))"
# 오래된 완전한 백업은 새로 완전한 백업을 만들었을 때만 지운다. 그래서 마지막 완전한 백업은 언제나 남는다.
old=(-name 'incomplete-*')
[ "$code" != 0 ] || old+=(-o -name '2*')
find "$BACKUPS" -maxdepth 1 -type d \( "${old[@]}" \) -mtime +14 -exec rm -rf {} +
if [ "$code" != 0 ]; then
  {
    echo "✖ 백업 일부 실패: 첨부 ${total}개 중 $(wc -l <"$BACKUPS/$name/$FAILED")개가 잘못됐습니다. DB와 나머지 첨부는 남겼습니다."
    show_failed "$BACKUPS/$name/$FAILED"
    echo "  할 일: docs/OPERATIONS.md의 '백업이 일부 실패했을 때'"
  } >&2
  exit 3
fi
