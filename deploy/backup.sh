#!/usr/bin/env bash
# DB와 첨부를 /var/backups/itoc/<시각>에 백업하고 14일이 지난 것을 지운다.
# itoc-backup.service가 실행한다(접속 정보는 /etc/itoc/backup.env의 PG* 환경변수). 직접 실행: sudo systemctl start itoc-backup
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"
umask 077

[ -n "${PGPASSWORD:-}" ] || die "직접 실행하지 말고 sudo systemctl start itoc-backup을 쓰세요."
# 백업이 디스크를 채워 DB까지 멈추지 않게 한다. 압축하기 전 크기로 넉넉하게 잡는다.
files=$(du -sm "$VAR/attachments" | cut -f1)
db=$(psql -X -v ON_ERROR_STOP=1 -qtA -c 'select pg_database_size(current_database()) / 1048576')
need=$((files + db))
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
# 담는 동안 새 첨부가 생기면 tar가 1로 끝난다. 그 첨부는 위 스냅샷에 없으므로 괜찮다. 대신 묶음이 온전한지 다시 읽어 본다.
tar -C "$VAR" --zstd -cf "$DIR/attachments.tar.zst" attachments || [ $? -eq 1 ] || die "첨부를 담지 못했습니다."
check_attachments "$DIR/attachments.tar.zst" "$DIR/attachments.tsv" || die "첨부가 DB와 일치하지 않아 백업을 중단했습니다."
rm "$DIR/attachments.tsv"
(cd "$DIR" && sha256sum db.dump rows.tsv attachments.tar.zst >SHA256SUMS)
mv -T "$DIR" "$BACKUPS/$name"
info "백업 $BACKUPS/$name ($(du -sh "$BACKUPS/$name" | cut -f1))"
# 새 백업이 성공했을 때만 오래된 것을 지운다.
find "$BACKUPS" -maxdepth 1 -type d -name '2*' -mtime +14 -exec rm -rf {} +
