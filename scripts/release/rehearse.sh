#!/usr/bin/env bash
# 배포 스크립트를 sudo 없이 예행한다. 임시 폴더와 임시 PostgreSQL에 설치·업그레이드·롤백·백업·복원을 실제로 실행한다.
# 운영이 설치된 서버에서도 실행할 수 있다. API는 3900 포트, DB는 임시 PostgreSQL만 쓴다.
# 사용법: scripts/release/build.sh && scripts/release/rehearse.sh
#         PostgreSQL을 다른 곳에 풀어 두었으면 PGBIN=<bin 폴더>로 알려 준다.
# 확인하지 못하는 것: systemd(자동 시작, 보안 제한), 80·443 포트, ufw, 계정 생성. 이것은 설치 뒤 `sudo itoc doctor`가 본다.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
trap 'echo "✖ 예행 실패: 줄 $LINENO — $BASH_COMMAND" >&2' ERR
TARBALL=$PWD/dist/itoc-$(cat VERSION).tar.gz
[ -f "$TARBALL" ] || { echo "먼저 scripts/release/build.sh를 실행하세요." >&2; exit 1; }
! ss -ltnH 'sport = :3900' | grep -q . || { echo "3900 포트를 쓰는 프로그램이 있습니다." >&2; exit 1; }

W=$(mktemp -d /tmp/itoc-rehearse.XXXX)
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}
export ITOC_PREFIX=$W/root PGHOST=$W PGPORT=55432 PGUSER=postgres
cleanup() {
  [ ! -f "$W/api.pid" ] || kill "$(cat "$W/api.pid")" 2>/dev/null || true
  "$PGBIN/pg_ctl" -D "$W/pg" stop -m fast >/dev/null 2>&1 || true
  rm -rf "$W"
}
trap cleanup EXIT

# 돌리는 동안 이 서버의 다른 계정이 접속하지 못하게 비밀번호를 매번 새로 만든다.
PGPASSWORD=$(openssl rand -hex 24)
export PGPASSWORD
"$PGBIN/initdb" -D "$W/pg" -U postgres -A scram-sha-256 --pwfile=<(printf '%s\n' "$PGPASSWORD") >/dev/null
"$PGBIN/pg_ctl" -D "$W/pg" -w -l "$W/pg.log" -o "-p $PGPORT -k $W -c listen_addresses=localhost" start >/dev/null

# root가 있어야 하는 명령만 흉내 낸다. 나머지는 실제 설치와 같은 코드가 실행된다.
mkdir -p "$W/shim" "$ITOC_PREFIX"/etc/nginx/{sites-available,sites-enabled}
for cmd in chown useradd ufw; do printf '#!/bin/sh\necho "    [예행] %s $*"\n' $cmd >"$W/shim/$cmd"; done
# $W/fail-nginx가 있으면 실패한다(설치 중간 실패를 흉내 낸다).
printf '#!/bin/sh\necho "    [예행] nginx $*"\n[ ! -e %s/fail-nginx ]\n' "$W" >"$W/shim/nginx"
printf '#!/bin/sh\nshift 3\nexec "$@"\n' >"$W/shim/runuser"
cat >"$W/shim/systemctl" <<SHIM
#!/usr/bin/env bash
case "\$*" in
  'restart itoc-api')
    [ ! -f $W/api.pid ] || { kill \$(cat $W/api.pid); sleep 1; }
    cd $ITOC_PREFIX/opt/itoc/current
    set -a; . ./release.env; . $ITOC_PREFIX/etc/itoc/itoc.env; NODE_ENV=production HOME=/nonexistent PORT=3900
    setsid node apps/api/src/server.ts >$W/api.log 2>&1 & echo \$! >$W/api.pid ;;
  'start itoc-backup')
    set -a; . $ITOC_PREFIX/etc/itoc/backup.env; exec bash $ITOC_PREFIX/opt/itoc/current/deploy/backup.sh ;;
  'start itoc-pdf-check')
    cd $ITOC_PREFIX/opt/itoc/current && PLAYWRIGHT_BROWSERS_PATH=\$PWD/browsers HOME=/nonexistent exec node apps/api/src/modules/reports/check-pdf.ts ;;
  is-failed*) exit 1 ;; # 실패한 서비스가 없다
  *) echo "    [예행] systemctl \$*" ;;
esac
SHIM
# 백업에서 tar의 종료 코드와 디스크 여유를 흉내 낸다. 파일이 없으면 진짜 명령 그대로다.
cat >"$W/shim/tar" <<SHIM
#!/usr/bin/env bash
$(command -v tar) "\$@" || exit
case "\$*" in *attachments.tar.zst\ --no-recursion*) [ ! -e $W/tar-exit ] || exit "\$(cat $W/tar-exit)" ;; esac
SHIM
cat >"$W/shim/df" <<SHIM
#!/usr/bin/env bash
if [ -e $W/disk-full ]; then printf ' Avail\n  2050M\n'; else exec $(command -v df) "\$@"; fi
SHIM
chmod +x "$W"/shim/*
export PATH=$W/shim:$PATH

# `! 명령`은 set -e에 걸리지 않으므로, 성공하면 안 되는 명령은 이것으로 확인한다.
refused() { if "$@"; then echo "✖ 거부되어야 하는데 성공했습니다: $*" >&2; exit 1; else echo "    → 예상대로 거부됨"; fi; }
say() { printf '\n██ %s\n' "$*"; }
current() { basename "$(readlink -f "$ITOC_PREFIX/opt/itoc/current")"; }
sql() { psql -X -qtA -v ON_ERROR_STOP=1 "$@"; }
# 커밋 이름만 다른 묶음을 만든다. 두 번째 인자가 있으면 API가 켜지지 않게 망가뜨린다.
variant() {
  rm -rf "$W/variant" && mkdir -p "$W/variant/out"
  tar -xzf "$TARBALL" -C "$W/variant"
  (
    cd "$W"/variant/itoc-*
    sed -i "s/^ITOC_COMMIT=.*/ITOC_COMMIT=$1/" release.env
    [ -z "${2:-}" ] || echo 'process.exit(1);' >apps/api/src/server.ts
    find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum >SHA256SUMS
  )
  (cd "$W/variant" && tar -czf "out/$1.tar.gz" itoc-*/ && cd out && sha256sum "$1.tar.gz" >SHA256SUMS)
}

say "개발 DB가 아직 itoc이면 설치를 거부하고 건드리지 않는다"
sql -c "CREATE ROLE itoc_owner LOGIN PASSWORD 'dev-owner'" -c "CREATE ROLE itoc_app LOGIN PASSWORD 'dev-app'"
sql -c 'CREATE DATABASE itoc OWNER itoc_owner'
DEV_URL=postgresql://itoc_owner:dev-owner@localhost:$PGPORT
DATABASE_OWNER_URL=$DEV_URL/itoc node apps/api/src/db/migrate.ts
refused bash deploy/install.sh "$TARBALL"
[ "$(sql -c "select string_agg(datname, ',') from pg_database where datname like 'itoc%'")" = itoc ]

say "개발 DB 분리: 접속 중이면 거부, 끊으면 성공, 다시 실행해도 그대로"
mkdir -p "$W/dev/deploy" && cp deploy/lib.sh deploy/split-dev-db.sh "$W/dev/deploy/"
printf 'DATABASE_URL=postgresql://itoc_app:dev-app@localhost:%s/itoc\nDATABASE_OWNER_URL=%s/itoc\nTEST_DATABASE_URL=%s/itoc_test\n' "$PGPORT" "$DEV_URL" "$DEV_URL" >"$W/dev/.env"
chmod 600 "$W/dev/.env"
sql -d itoc -c 'select pg_sleep(4)' >/dev/null &
sleep 1
refused bash "$W/dev/deploy/split-dev-db.sh"
wait $!
bash "$W/dev/deploy/split-dev-db.sh"
bash "$W/dev/deploy/split-dev-db.sh"
[ "$(stat -c %a "$W/dev/.env")" = 600 ]
[ "$(grep -c '/itoc_dev$' "$W/dev/.env")" = 2 ] && grep -q '/itoc_test$' "$W/dev/.env"

say "설치 중간(데이터를 넣은 뒤)에 실패해도 같은 명령으로 이어서 설치한다"
touch "$W/fail-nginx"
refused bash deploy/install.sh "$TARBALL"
[ "$(sql -d itoc -c 'select count(*) from users')" = 6 ] && [ ! -e "$ITOC_PREFIX/opt/itoc/current" ]
secrets=$(sha256sum "$ITOC_PREFIX"/etc/itoc/*.env)
rm "$W/fail-nginx"

say "새 설치"
bash deploy/install.sh "$TARBALL"
[ "$(sha256sum "$ITOC_PREFIX"/etc/itoc/*.env)" = "$secrets" ]
[ -z "$(find "$ITOC_PREFIX/opt/itoc/releases" ! -type l \( ! -perm -o+r -o -perm /022 \))" ]
first=$(current)
[ "$(grep -E '^(ADMIN|LEAD|AGENT0[1-4])_PASSWORD=.{16}$' "$ITOC_PREFIX/etc/itoc/admin.env" | cut -d= -f2 | sort -u | wc -l)" = 6 ]
[ "$(sql -d itoc -c 'select count(distinct password_hash) from users where must_change_password')" = 6 ]
refused bash deploy/install.sh "$TARBALL"
bash "$W/dev/deploy/split-dev-db.sh" # 설치 뒤에 다시 실행해도 운영 DB를 건드리지 않는다.
[ "$(sql -c "select pg_get_userbyid(datdba) from pg_database where datname = 'itoc'")" = itoc_prod_owner ]

say "권한: 개발 계정은 운영 DB에 접속할 수 없고, 비밀 파일은 600"
for login in itoc_owner:dev-owner itoc_app:dev-app; do
  refused psql "postgresql://$login@localhost:$PGPORT/itoc" -c 'select 1'
done
[ -z "$(find "$ITOC_PREFIX/etc/itoc" "$ITOC_PREFIX/var/backups" -type f ! -perm 600 ! -name '*.crt' ! -name '*.srl')" ]
curl -fsS http://127.0.0.1:3900/api/health && echo

say "업그레이드: 전에 저장한 첨부도 서비스 그룹이 읽게 된다"
old=$ITOC_PREFIX/var/lib/itoc/attachments/cd
mkdir -m 700 "$old" && echo a >"$old/cd-old" && chmod 600 "$old/cd-old"
variant aaaaaaa
bash deploy/upgrade.sh "$W/variant/out/aaaaaaa.tar.gz"
[ "$(current)" = aaaaaaa ]
[ "$(stat -c %a "$old" "$old/cd-old" | xargs)" = '750 640' ]
rm -r "$old"

say "켜지지 않는 릴리스는 자동으로 되돌린다"
variant bbbbbbb broken
refused bash deploy/upgrade.sh "$W/variant/out/bbbbbbb.tar.gz"
[ "$(current)" = aaaaaaa ]

say "손상된 묶음은 풀지 않는다"
variant ccccccc
echo x >>"$W/variant/out/ccccccc.tar.gz"
refused bash deploy/upgrade.sh "$W/variant/out/ccccccc.tar.gz"
[ "$(current)" = aaaaaaa ]

say "롤백"
bash "$ITOC_PREFIX/opt/itoc/current/deploy/rollback.sh"
[ "$(current)" = "$first" ]

restore=$ITOC_PREFIX/opt/itoc/current/deploy/restore.sh
store=$ITOC_PREFIX/var/backups/itoc files=$ITOC_PREFIX/var/lib/itoc/attachments
# DB와 파일에 첨부를 함께 넣는다.
attach() {
  mkdir -p "$files/${1:0:2}" && echo "$2" >"$files/${1:0:2}/$1"
  sql -d itoc -c "insert into attachments (ticket_id, original_name, storage_key, mime_type, size_bytes, sha256) select min(id), 'a.txt', '$1', 'text/plain', $(stat -c %s "$files/${1:0:2}/$1"), '$(sha256sum <"$files/${1:0:2}/$1" | cut -d' ' -f1)' from tickets"
}
count() { find "$store" -mindepth 1 -maxdepth 1 -type d -name "$1" | wc -l; }
newest() { find "$store" -mindepth 1 -maxdepth 1 -type d -name "$1" | sort | tail -1; }
# 백업이 3으로 끝나고, 완전한 백업은 늘지 않고, 표준 입력에 적은 첨부만 까닭과 함께 적혀야 한다.
partly() {
  local code=0 whole
  whole=$(count '2*')
  sleep 1
  systemctl start itoc-backup || code=$?
  [ "$code" = 3 ] && [ "$(count '2*')" = "$whole" ]
  diff <(cut -f2,3 "$(newest 'incomplete-*')/attachments-failed.tsv") -
}

say "백업 1/5: 모두 정상"
attach ab-rehearse a
attach cd-good good
chmod 2710 "$files/ab" # 저절로 생기는 폴더와 구별되는 권한. 되살린 뒤에도 같아야 한다.
ab_mode=2710
sleep 1 && systemctl start itoc-backup
[ "$(count 'incomplete-*')" = 0 ] && [ ! -e "$(newest '2*')/attachments-failed.tsv" ]
bash "$restore" latest itoc_restore_check

say "백업 2/5: 첨부가 없어도 DB와 나머지 첨부는 남고, 완전한 백업으로 보이지 않는다"
mv "$files/ab/ab-rehearse" "$W/kept"
partly <<<$'ab-rehearse\t없음'
bad=$(newest 'incomplete-*')
[ "$(tar --zstd -xOf "$bad/attachments.tar.zst" attachments/cd/cd-good)" = good ]
bash "$restore" "$bad" itoc_restore_check | tee "$W/restore.txt"
grep -q '^행 수: 일치' "$W/restore.txt" && grep -q 'ab-rehearse): 없음' "$W/restore.txt" && ! grep -q '✔' "$W/restore.txt"
bash "$restore" latest itoc_restore_check | tee "$W/restore.txt" # latest는 완전한 백업을 고르고, 더 새로운 것이 있다고 알린다.
grep -qF "$bad" "$W/restore.txt" && grep -qF "백업 $(basename "$(newest '2*')") " "$W/restore.txt"
(bash "$ITOC_PREFIX/opt/itoc/current/deploy/itoc" doctor || true) >"$W/doctor.txt" 2>&1
grep -F '마지막 백업이 일부 실패함(첨부 1개)' "$W/doctor.txt"

say "백업 3/5: 빈 첨부"
: >"$files/ab/ab-rehearse"
partly <<<$'ab-rehearse\t비었음'

say "백업 4/5: 크기는 같고 내용이 다른 첨부. 잘못된 것이 여럿이면 모두 적는다"
echo b >"$files/ab/ab-rehearse"
partly <<<$'ab-rehearse\t내용이 다름'
mv "$files/cd/cd-good" "$W/good"
partly <<<$'ab-rehearse\t내용이 다름\ncd-good\t없음'
mv "$W/good" "$files/cd/cd-good"

say "보관 정리: 일부 실패가 이어져도 마지막 완전한 백업은 지우지 않는다"
whole=$(count '2*')
find "$store" -mindepth 1 -maxdepth 1 -type d -exec touch -d '20 days ago' {} +
partly <<<$'ab-rehearse\t내용이 다름'
[ "$(count '2*')" = "$whole" ] && [ "$(count 'incomplete-*')" = 1 ]

say "업그레이드: 일부 실패한 백업이면 멈추고, 사람이 확인한 목록과 같을 때만 진행하고 기록한다"
variant ddddddd
refused bash deploy/upgrade.sh "$W/variant/out/ddddddd.tar.gz"
seen=$(basename "$(newest 'incomplete-*')")
refused bash deploy/upgrade.sh "$W/variant/out/ddddddd.tar.gz" --accept-incomplete incomplete-20200101-000000
: >"$files/ab/ab-rehearse"
sleep 1 && refused bash deploy/upgrade.sh "$W/variant/out/ddddddd.tar.gz" --accept-incomplete "$seen" # 확인한 뒤에 달라졌다
[ "$(current)" = "$first" ] && [ ! -e "$store/accepted-incomplete.log" ]
echo b >"$files/ab/ab-rehearse"
sleep 1 && bash deploy/upgrade.sh "$W/variant/out/ddddddd.tar.gz" --accept-incomplete "$seen"
[ "$(current)" = ddddddd ] && [ "$(stat -c %a "$store/accepted-incomplete.log")" = 600 ]
grep -q "$first → ddddddd" "$store/accepted-incomplete.log" && grep -q 'ab-rehearse): 내용이 다름' "$store/accepted-incomplete.log"
bash "$ITOC_PREFIX/opt/itoc/current/deploy/rollback.sh"
[ "$(current)" = "$first" ]

say "백업 5/5: 관계없는 파일이 있어도 완전한 백업이 되고, 그 파일은 담지 않는다"
# docs/OPERATIONS.md의 '백업이 일부 실패했을 때': 폴더째 사라진 첨부를 마지막 완전한 백업에서 되살려도 서비스 그룹이 쓸 수 있다.
mv "$files/ab" "$W/broken-ab"
tar -C "$ITOC_PREFIX/var/lib/itoc" --zstd -xpf "$(newest '2*')/attachments.tar.zst" --no-recursion attachments attachments/ab attachments/ab/ab-rehearse
cmp "$W/kept" "$files/ab/ab-rehearse" && [ "$(stat -c %a "$files/ab")" = "$ab_mode" ]
touch "$files/.note.swp" "$files/ab/메모 1.txt" && mkdir "$files/lost+found" && mkfifo "$files/ab/pipe" && ln -s /etc/passwd "$files/ab/ab-link"
sleep 1 && systemctl start itoc-backup
[ "$(tar --zstd -tf "$(newest '2*')/attachments.tar.zst" | sort | xargs)" = 'attachments/ attachments/ab/ attachments/ab/ab-rehearse attachments/cd/ attachments/cd/cd-good' ]
[ "$(count '2*')" = 1 ] # 새로 완전한 백업을 만들었으므로 오래된 것을 지웠다.
bash "$restore" latest itoc_restore_check
find "$files" \( -name .note.swp -o -name '메모 1.txt' -o -name lost+found -o -name pipe -o -name ab-link \) -delete

say "백업: 담는 동안 첨부가 늘어도 성공하고, tar 오류나 디스크 부족이면 남기지 않는다"
backups() { find "$ITOC_PREFIX/var/backups/itoc" -mindepth 1 -maxdepth 1 -type d | wc -l; }
n=$(backups)
sleep 1 && echo 1 >"$W/tar-exit" && systemctl start itoc-backup
[ "$(backups)" = $((n + 1)) ]
bash "$restore" latest itoc_restore_check
sleep 1 && echo 2 >"$W/tar-exit" && refused systemctl start itoc-backup
rm "$W/tar-exit"
touch "$W/disk-full" && refused systemctl start itoc-backup
rm "$W/disk-full"
[ "$(backups)" = $((n + 1)) ]

say "복원: 손상·불일치를 찾아내고, 운영 DB 이름은 거부한다"
refused bash "$restore" latest itoc
last=$(ls -d "$ITOC_PREFIX"/var/backups/itoc/2* | tail -1)
cp -r "$last" "$W/bad-content"
mkdir -p "$W/wrong/attachments/ab"
echo b >"$W/wrong/attachments/ab/ab-rehearse"
tar -C "$W/wrong" --zstd -cf "$W/bad-content/attachments.tar.zst" attachments
(cd "$W/bad-content" && sha256sum db.dump rows.tsv attachments.tar.zst >SHA256SUMS)
refused bash "$restore" "$W/bad-content" itoc_restore_check
# 첨부가 잘못된 옛 백업으로 실제 복구를 해도 DB는 쓸 수 있게 남고(로그인은 끊는다), 실패로 끝난다.
refused bash "$restore" "$W/bad-content" itoc_restore_old | tee "$W/restore.txt"
grep -q '모두 끊음' "$W/restore.txt" && sql -c 'DROP DATABASE itoc_restore_old'
cp -r "$last" "$W/tampered"
sed -i 's/^public.users\t.*/public.users\t999/' "$W/tampered/rows.tsv"
refused bash "$restore" "$W/tampered" itoc_restore_check # 해시 불일치
(cd "$W/tampered" && sha256sum db.dump rows.tsv attachments.tar.zst >SHA256SUMS)
refused bash "$restore" "$W/tampered" itoc_restore_check # 행 수 불일치
bash "$restore" latest itoc_restore_check

say "docs/OPERATIONS.md의 '백업으로 되돌리기'"
sql -d itoc -c "insert into sessions (id, user_id, expires_at) select 'rehearse', min(id), now() + interval '1 hour' from users" \
  -c "insert into requester_sessions (id, remember, expires_at) values ('rehearse', true, now() + interval '1 day')" \
  -c "update tickets set access_code_hash = 'before' where id in (1, 2)"
sleep 1 && systemctl start itoc-backup
last=$(ls -d "$ITOC_PREFIX"/var/backups/itoc/2* | tail -1)
sql -d itoc -c "update tickets set title = '백업 뒤에 바뀐 제목', access_code_hash = 'after' where id = 1" \
  -c 'update tickets set access_code_hash = null where id = 2' \
  -c "update users set is_active = false where login_id = 'agent04'" \
  -c "update users set password_hash = 'changed' where login_id = 'lead'"
kill "$(cat "$W/api.pid")" && rm "$W/api.pid" && sleep 1
bash "$restore" "$last" itoc_restore_main | tee "$W/restore.txt"
grep -q '끈 계정: agent04$' "$W/restore.txt" && grep -q '초기화): lead$' "$W/restore.txt"
sql -c 'ALTER DATABASE itoc RENAME TO itoc_before_restore' -c 'ALTER DATABASE itoc_restore_main RENAME TO itoc'
rm -r "$ITOC_PREFIX/var/lib/itoc/attachments/ab"
tar -C "$ITOC_PREFIX/var/lib/itoc" --zstd -xpf "$last/attachments.tar.zst"
[ -f "$ITOC_PREFIX/var/lib/itoc/attachments/ab/ab-rehearse" ]
systemctl restart itoc-api && sleep 3 && curl -fsS http://127.0.0.1:3900/api/health && echo
[ "$(sql -d itoc -c "select count(*) from tickets where title = '백업 뒤에 바뀐 제목'")" = 0 ]
[ "$(sql -d itoc -c 'select (select count(*) from sessions) + (select count(*) from requester_sessions)')" = 0 ]
[ "$(sql -d itoc -c 'select string_agg(coalesce(access_code_hash, '"'없음'"'), '"','"' order by id) from tickets where id in (1, 2)')" = 'after,없음' ]
[ "$(sql -d itoc -c "select string_agg(login_id::text, ',') from users where not is_active")" = agent04 ]
refused psql "postgresql://itoc_app:dev-app@localhost:$PGPORT/itoc" -c 'select 1'
systemctl start itoc-backup # 복구한 DB도 매일 백업이 된다.
bash "$restore" latest itoc_restore_check

say "--empty로 설치하면 관리자만 있다"
kill "$(cat "$W/api.pid")" && rm "$W/api.pid" && sleep 1
sql -c 'DROP DATABASE itoc'
rm -rf "$ITOC_PREFIX"/{opt,etc/itoc,var}
bash deploy/install.sh "$TARBALL" --empty >/dev/null
[ "$(sql -d itoc -c "select string_agg(login_id, ',') || (select data_mode from app_settings) from users")" = adminLIVE ]

say "✔ 예행 통과"
