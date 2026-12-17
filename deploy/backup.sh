#!/usr/bin/env bash
# DB와 첨부를 /var/backups/itoc/<시각>에 백업하고 14일이 지난 것을 지운다.
# itoc-backup.service가 실행한다(접속 정보는 /etc/itoc/backup.env의 PG* 환경변수). 직접 실행: sudo systemctl start itoc-backup
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"
umask 077

[ -n "${PGPASSWORD:-}" ] || die "직접 실행하지 말고 sudo systemctl start itoc-backup을 쓰세요."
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
COMMIT;
SQL
# 첨부는 DB보다 나중에 담는다. 그래야 DB에 있는 첨부가 빠지지 않는다.
tar -C "$VAR" --zstd -cf "$DIR/attachments.tar.zst" attachments
(cd "$DIR" && sha256sum db.dump rows.tsv attachments.tar.zst >SHA256SUMS)
mv "$DIR" "$BACKUPS/$name"
info "백업 $BACKUPS/$name ($(du -sh "$BACKUPS/$name" | cut -f1))"
# 새 백업이 성공했을 때만 오래된 것을 지운다.
find "$BACKUPS" -maxdepth 1 -type d -name '2*' -mtime +14 -exec rm -rf {} +
