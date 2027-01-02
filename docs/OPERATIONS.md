# 운영 안내

Ubuntu 22.04 VM 한 대에 설치한다. 설계는 [DESIGN.md](DESIGN.md) 10절, 검증 결과는 [VERIFICATION.md](../VERIFICATION.md). 명령은 모두 저장소 폴더(`~/itoc`)에서 실행한다.

## 처음 설치

### 지원 환경
- Ubuntu 22.04 LTS, x86-64 서버 한 대. CPU 2개, 메모리 4GB, 디스크 40GB 이상 권장
- 설치 준비와 묶음 제작에는 인터넷이 필요하다. 설치한 뒤에는 필요 없다
- 다른 배포판과 ARM 서버는 확인하지 않았다

### 1. 준비
새 서버라면 아래를 한 번 실행한다. Node.js 26, pnpm, PostgreSQL 18, nginx, 한글 글꼴, 개발용 DB(`itoc_dev`·`itoc_test`)를 준비한다.

```bash
sudo apt update && sudo apt install -y git
git clone --branch v1.4.0 https://github.com/hacknyang-back/IT-Operations-Center-ITOC.git ~/itoc && cd ~/itoc
sudo bash scripts/setup-dev.sh
```

이 스크립트는 방화벽(ufw)을 켜고 22·80·443과 개발용 5173을 허용한다. 개발을 하지 않는 서버면 `sudo ufw delete allow 5173/tcp`로 닫는다. SSH를 22가 아닌 포트로 쓰면 실행하기 전에 그 포트를 먼저 허용한다. 마지막 환경 점검에서 `SEED_PASSWORD`나 `Claude CLI` 관련 실패는 개발할 때만 필요하므로 설치에는 영향이 없다.

PostgreSQL에서 직접 할 일은 없다. 운영 DB `itoc`와 계정은 설치 스크립트가 만든다. 예전에 개발 DB 이름을 `itoc`로 쓰던 서버만 먼저 `sudo bash deploy/split-dev-db.sh`를 실행한다.

### 2. 설치 묶음 만들기
sudo 없이 실행한다. 저장소에 커밋하지 않은 변경이 있으면 거부한다.

```bash
pnpm install
pnpm exec playwright install chromium   # PDF 보고서용. 묶음에 들어간다
scripts/release/build.sh                # dist/itoc-1.4.0.tar.gz와 dist/SHA256SUMS
scripts/release/rehearse.sh             # 선택: 임시 폴더에서 설치 전 과정을 예행한다. 묶음 만들기까지 합쳐 5분 안팎
```

Release에 올린 소스 묶음에는 Git 정보가 없어 `build.sh`를 실행할 수 없다. 설치할 때는 위처럼 `git clone`을 쓴다.

### 3. 운영 설치
첫 백업, 복원 시험, 점검까지 한 번에 실행한다. 둘 중 하나만 고른다.

```bash
sudo bash deploy/install.sh dist/itoc-1.4.0.tar.gz            # 예시 데이터로 시작
sudo bash deploy/install.sh dist/itoc-1.4.0.tar.gz --empty    # 관리자 계정만 있는 빈 상태로 시작
```

> **`pnpm db:reset`은 설치 명령이 아니다.** 개발 DB를 지우고 예시 데이터를 다시 넣는 개발 전용 명령이며, 운영 DB `itoc`에는 실행되지 않는다.

### 4. 첫 접속
1. `sudo grep ADMIN_PASSWORD /etc/itoc/admin.env`로 관리자(`admin`)의 최초 비밀번호를 본다.
2. `https://<VM-IP>/login`에서 로그인하고 비밀번호를 바꾼다.
3. 직원에게는 `https://<VM-IP>`를 안내한다. 로그인이 필요 없다.
4. 인증서 경고를 없애려면 아래 [사내 인증서](#windows-pc에-사내-인증서-설치)를 PC에 설치한다.

### 자주 나는 설치 오류

| 메시지·증상 | 해결 |
|---|---|
| `커밋하지 않은 변경이 있습니다` | `git status`로 확인하고 커밋하거나 되돌린다 |
| `PDF용 Chromium이 없습니다` | `pnpm exec playwright install chromium` |
| `... 이(가) 없습니다. scripts/setup-dev.sh를 먼저 실행하세요` | 1단계를 실행한다 |
| `Node.js 26 이상이 필요합니다` | `node -v`를 확인하고 Node.js 26을 설치한다 |
| `DB itoc가 아직 개발용입니다` | `sudo bash deploy/split-dev-db.sh` |
| `이미 설치되어 있습니다` | `deploy/upgrade.sh`를 쓴다 |
| `SHA256SUMS가 묶음과 같은 폴더에 없습니다` | `dist` 폴더의 두 파일을 함께 둔다 |
| 브라우저가 열리지 않음 | `sudo itoc doctor`, 이어서 아래 [장애 대응](#장애-대응) |

### 설치가 바꾸는 것

설치가 서버에 바꾸는 것: `itoc` 계정, `/opt/itoc`·`/etc/itoc`·`/var/lib/itoc`·`/var/backups/itoc`, PostgreSQL의 운영 계정 3개와 DB `itoc`, systemd 서비스(`/etc/systemd/system/itoc-*`), nginx 사이트(기본 사이트는 끈다), `/usr/local/bin/itoc`, ufw 규칙(80·443 허용, 3000 허용 삭제. 방화벽을 켜거나 끄지는 않는다).

7단계까지 실패하면 원인을 고치고 같은 명령을 다시 실행한다. 8단계에서 실패하면 설치는 끝난 것이므로 `sudo itoc doctor`로 원인을 찾는다. 최초 비밀번호는 `sudo grep _PASSWORD /etc/itoc/admin.env`로 본다(`admin`은 `ADMIN_PASSWORD`, `lead`는 `LEAD_PASSWORD`, `agent01`은 `AGENT01_PASSWORD`). 계정마다 다르고, 모두 첫 로그인에서 바꿔야 한다.

### Windows PC에 사내 인증서 설치
1. PowerShell에서 `scp guru@<VM-IP>:/opt/itoc/itoc-ca.crt .`
2. 받은 파일을 더블클릭 → 인증서 설치 → 로컬 컴퓨터 → "신뢰할 수 있는 루트 인증 기관". 설치하기 전에 자세히 탭의 지문을 서버의 값과 비교한다: `openssl x509 -in /opt/itoc/itoc-ca.crt -noout -fingerprint -sha1`
3. 브라우저를 다시 켜고 `https://<VM-IP>`로 접속한다. `itoc.local`로 접속하려면 `C:\Windows\System32\drivers\etc\hosts`에 `<VM-IP> itoc.local`을 추가한다.

이 CA는 사설 IP 대역과 `.local` 이름에만 쓸 수 있게 제한되어 있다. VM의 IP가 바뀌면 `sudo bash deploy/make-cert.sh`만 다시 실행한다. PC에 다시 설치할 필요는 없다.

## 파일 위치

| 경로 | 내용 |
|---|---|
| `/opt/itoc/current`, `previous` | 실행 중인 릴리스와 바로 전 릴리스 (`releases/<커밋>`) |
| `/etc/itoc` | 비밀 값과 인증서. root만 읽는다 |
| `/var/lib/itoc/attachments` | 첨부 파일 |
| `/var/backups/itoc/<시각>` | 완전한 백업. 14일 보관. 일부 실패가 이어지는 동안에는 오래된 것도 지우지 않는다 |
| `/var/backups/itoc/incomplete-<시각>` | 일부 실패한 백업. DB와 멀쩡한 첨부가 들어 있고, 잘못된 첨부는 `attachments-failed.tsv`에 적힌다. 14일 보관 |

## 일상 운영

```bash
sudo itoc doctor                        # 전체 점검
sudo systemctl status itoc-api          # 상태. start / stop / restart
journalctl -u itoc-api -f               # API 로그
sudo tail -f /var/log/nginx/itoc_error.log
systemctl list-timers itoc-backup.timer # 다음 백업 시각(매일 02:00)
sudo systemctl start itoc-backup        # 지금 백업
```

백업이 끝난 뒤에도 디스크에 2GB가 남을 만큼 여유가 있어야 백업한다. 모자라면 백업하지 않고 실패로 남으며 `doctor`가 알린다. 디스크 여유가 3GB보다 적으면 첨부도 받지 않는다.

**백업은 같은 서버에만 있다.** VM이 통째로 사라지는 경우에 대비해 `/var/backups/itoc`를 다른 장비로 주기적으로 복사해야 한다.

### 백업이 일부 실패했을 때

첨부가 없거나, 비었거나, 내용이 DB의 기록과 다르면 백업은 **일부 실패**로 끝난다. DB와 나머지 첨부는 `incomplete-<시각>`에 남는다. `doctor`가 실패로 알리고, `journalctl -u itoc-backup -n 30`에 잘못된 첨부의 번호, 저장 이름, 까닭이 나온다. 첨부를 고칠 때까지 매일 그렇다.

1. 한 번 더 백업해 본다: `sudo systemctl start itoc-backup`. 백업하는 몇 초 사이에 누가 첨부를 지웠다면 이번에는 완전한 백업이 된다.
2. 어느 요청의 첨부인지 본다. `1, 2` 자리에 나온 번호를 적는다.
   ```bash
   sudo cat /var/backups/itoc/incomplete-<시각>/attachments-failed.tsv
   sudo -u postgres psql -d itoc -c 'select a.id, t.ticket_no, a.original_name, a.created_at from attachments a join tickets t on t.id = a.ticket_id where a.id in (1, 2)'
   ```
3. 마지막 완전한 백업에서 그 파일만 되살린다. `ab`는 저장 이름의 앞 두 글자다. 악성코드 때문에 일부러 지운 파일이면 되살리지 않는다.
   ```bash
   sudo tar -C /var/lib/itoc --zstd -xpf /var/backups/itoc/<시각>/attachments.tar.zst --no-recursion attachments attachments/ab attachments/ab/<저장 이름>
   ```
   폴더 이름(`attachments`, `attachments/ab`)도 함께 적는다. 폴더째 사라졌을 때 파일만 풀면 root의 폴더가 새로 생겨, 그 뒤로 ITOC가 거기에 첨부를 저장하지 못한다.
4. 되살릴 곳이 없으면, 진행 중인 요청은 올린 사람이 화면에서 그 첨부를 지우고 다시 올린다. 이미 종결된 요청은 화면에서 지울 수 없어 일부 실패로 남는다.
5. 다시 백업해 `<시각>` 폴더가 생겼는지 본다.

업그레이드는 일부 실패한 백업에서 멈춘다(실행 중인 버전이 v1.4.0 이상일 때). 위의 방법으로 고칠 수 없고, 나온 첨부가 백업에 없어도 된다고 판단했으면 그때 나온 이름을 붙여 다시 실행한다. 백업을 새로 만들어 잘못된 첨부가 그 이름의 목록과 똑같을 때만 진행하고, 누가 언제 무엇을 허락했는지 `/var/backups/itoc/accepted-incomplete.log`에 남긴다.

```bash
sudo bash deploy/upgrade.sh dist/itoc-<버전>.tar.gz --accept-incomplete incomplete-<시각>
```

첨부 폴더에 있는 관계없는 파일(편집기의 임시 파일 같은 것)은 담지 않고 수만 알린다. 이것 때문에 백업이 실패하지는 않는다.

## 보안 점검

```bash
scripts/security/install-tools.sh         # 처음 한 번. JRE·ZAP·ClamAV를 홈 폴더에 설치한다(sudo 없음, 약 500MB)
scripts/security/run-all.sh               # 15개 분야 전체(1시간 안팎). 커밋한 상태에서, 다른 테스트와 함께 실행하지 않는다
sudo bash scripts/security/root-checks.sh # 운영 첨부 파일 악성코드 검사와 백업·복원 점검. 이어서 run-all.sh 05 15
```

결과는 `/security`(팀장·관리자)와 `/trust`(로그인 전)에 나온다. 원본 로그는 `.data/security/`(커밋하지 않음), 요약은 `docs/evidence/<날짜>/`에 남는다. 결과 파일과 문서를 커밋한 뒤 `scripts/release/build.sh`로 묶음을 만들고 업그레이드한다. 설치본의 코드가 점검한 코드와 다르면 화면 위에 '빌드 불일치'가 뜬다.

## 업그레이드와 롤백

```bash
git fetch --tags && git checkout v<새 버전> && pnpm install && scripts/release/build.sh
sudo bash deploy/upgrade.sh dist/itoc-<버전>.tar.gz   # 백업 → 마이그레이션 → 전환. 실패하면 자동으로 되돌린다
sudo bash /opt/itoc/current/deploy/rollback.sh        # 바로 전 릴리스로
```

v1.3.0 이하에서 올릴 때의 백업은 옛 스크립트가 만들어 첨부의 내용을 확인하지 않는다. 올린 뒤 `sudo systemctl start itoc-backup`을 한 번 실행해 첨부까지 확인한다. 일부 실패가 나오면 전부터 잘못돼 있던 첨부다. [위의 방법](#백업이-일부-실패했을-때)대로 한다.

롤백은 DB를 되돌리지 않는다. 마이그레이션 때문에 이전 릴리스가 동작하지 않으면 아래 절차로 업그레이드 직전 백업을 쓴다.
이전 릴리스 폴더는 자동으로 지우지 않는다(하나에 약 500MB). 디스크가 부족하면 `current`·`previous`가 가리키지 않는 것을 지운다.

## 백업으로 되돌리기

복원 시험(운영에 영향 없음): `sudo bash /opt/itoc/current/deploy/restore.sh latest itoc_restore_check`

`latest`는 완전한 백업만 고른다. 더 새로운 일부 실패 백업이 있으면 알려 준다. 최근에 입력한 내용이 중요하면 그 폴더(`incomplete-<시각>`)를 적어 복원하고, 빠진 첨부만 앞의 완전한 백업에서 되살린다.

실제 복구. 백업 이후에 입력한 내용은 사라진다. 지금 DB는 지우지 않고 이름만 바꿔 남겨 둔다.

```bash
sudo systemctl stop itoc-api
sudo bash /opt/itoc/current/deploy/restore.sh /var/backups/itoc/<시각> itoc_restore_main
sudo -u postgres psql -c 'ALTER DATABASE itoc RENAME TO itoc_before_restore' -c 'ALTER DATABASE itoc_restore_main RENAME TO itoc'
sudo tar -C /var/lib/itoc --zstd -xpf /var/backups/itoc/<시각>/attachments.tar.zst
sudo chmod -R u=rwX,g=rX,o= /var/lib/itoc/attachments   # v1.1.0까지의 백업은 첨부 권한이 다르다
sudo bash -c '. /opt/itoc/current/deploy/lib.sh && migrate /opt/itoc/current'   # 업그레이드하기 전의 백업이면 DB 구조를 지금 릴리스에 맞춘다
sudo systemctl start itoc-api && sudo itoc doctor
```

`restore.sh`는 되돌린 DB에서 로그인과 직원 브라우저의 기억을 모두 끊고, 지금 꺼져 있는 계정은 꺼진 채로, 확인코드는 지금 것으로 맞춘다. 역할이나 비밀번호가 백업 때의 것으로 돌아간 계정은 이름을 알려 주므로, 계정 관리에서 확인하고 비밀번호를 초기화한다. 지금 DB를 읽을 수 없을 만큼 망가졌으면 이 작업을 하지 못했다고 알린다. 그때는 켜기 전에 꺼 둔 계정이 있었는지 확인한다.

## 장애 대응

| 증상 | 확인 |
|---|---|
| "저장 공간이 부족해 첨부를 받을 수 없습니다" | 디스크 여유가 3GB보다 적다. 옛 릴리스 폴더나 백업을 옮기거나 디스크를 늘린다 |
| "하루에 올릴 수 있는 첨부 크기를 넘었습니다" | 직원이 올리는 첨부의 하루 한도(주소 하나당 400MB, 모두 1GB). 담당자가 올리는 첨부에는 없다 |
| 여러 직원이 한꺼번에 "잠시 후 다시 시도" | 한 주소에서 너무 많은 요청이 왔다. 직원이 모두 한 주소로 보이는 망이면 nginx의 한도(`deploy/nginx/itoc.conf`)를 확인한다 |
| "임시 비밀번호의 사용 기한이 지났습니다" | 24시간이 지났다. 계정 관리에서 다시 만들어 준다 |
| 화면이 열리지 않음 | `sudo itoc doctor` → nginx·API·DB 순서로 실패한 항목을 본다 |
| "서버에 연결할 수 없습니다" | `journalctl -u itoc-api -n 50`, `systemctl status postgresql` |
| 인증서 경고 | `doctor`의 인증서 항목. IP가 바뀌었거나 만료됐으면 `make-cert.sh` |
| PDF만 실패 | `sudo systemctl start itoc-pdf-check; journalctl -u itoc-pdf-check -n 30` |
| 관리자 전원이 비밀번호를 잊음 | 복구 기능이 없다. 다른 관리자가 한 명이라도 있으면 계정 관리에서 초기화한다. 관리자는 두 명 이상 두는 것을 권한다 |

## 개발과 운영의 분리

| | 개발 | 운영 |
|---|---|---|
| DB | `itoc_dev` (테스트는 `itoc_test`) | `itoc` |
| API 포트 | 3001 | 3000 (서버 안에서만) |
| 접속 | `http://<VM-IP>:5173` | `https://<VM-IP>` |
| 설정 | `~/itoc/.env` | `/etc/itoc` |

`pnpm db:reset`은 `itoc`를 항상 거부하고, 개발 계정은 운영 DB에 접속할 수 없다.
