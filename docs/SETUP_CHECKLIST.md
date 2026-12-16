# Ubuntu 22.04 초기 세팅 체크리스트 (Claude CLI 개발 착수 전)

> **누가 무엇을 하나**
> - **🧑 사람이 직접**: `sudo`가 필요한 시스템 설치, 계정 로그인. Claude CLI는 sudo 비밀번호를 대화형으로 넣을 수 없으므로 이 부분은 직접 실행하는 게 가장 빠르고 안전하다.
> - **🤖 Claude CLI가**: 저장소 안의 모든 것(코드, 마이그레이션, 테스트, `deploy/` 스크립트 작성). 나중에 운영 단계에서 Claude가 `deploy/install.sh`를 만들면, 실행은 사람이 `sudo bash deploy/install.sh`로 한다. 이 스크립트가 곧 "다른 사람이 설치하는 방법"이 된다.
>
> 마지막 단계의 `scripts/check-env.sh`가 전부 ✅이면 Claude CLI를 시작한다.

---

## 0. VMware VM 준비 🧑

- [ ] VM 사양: **vCPU 2개 이상, RAM 4GB 이상(권장 6–8GB), 디스크 40GB 이상**
  (Claude CLI + Vite 빌드 + PostgreSQL + Playwright Chromium이 동시에 돈다)
- [ ] 네트워크 어댑터를 **브리지(Bridged)** 로 설정 → Windows 호스트 브라우저에서 VM IP로 바로 접속 가능
  (NAT를 쓸 경우 VMware 포트 포워딩 443→443, 22→2222 설정)
- [ ] 작업 시작 전 **VMware 스냅샷** 생성: 이름 `00-clean-ubuntu`
- [ ] 아래 체크리스트를 마친 뒤 스냅샷 `01-dev-ready` 생성 (실수해도 여기로 돌아오면 된다)

## 1. 기본 패키지·시간대·로케일 🧑

```bash
sudo apt update && sudo apt -y upgrade
sudo apt install -y build-essential git curl wget ca-certificates gnupg lsb-release \
  unzip zstd jq htop sysstat net-tools ufw openssl
sudo timedatectl set-timezone Asia/Seoul
sudo apt install -y language-pack-ko && sudo locale-gen ko_KR.UTF-8
sudo hostnamectl set-hostname itoc-server
```
- [ ] `timedatectl` → `Asia/Seoul` 확인
- [ ] (선택) open-vm-tools 설치 확인: `sudo apt install -y open-vm-tools`

## 2. Node.js 26 LTS + pnpm 🧑

```bash
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt install -y nodejs
node -v            # v26.x
sudo npm install -g pnpm     # Node 25+는 corepack이 기본 포함되지 않음
pnpm -v
```
- [ ] `node -v`가 v26으로 시작
- [ ] `pnpm -v` 정상 출력
> NodeSource에 26이 없거나 문제가 있으면 `setup_24.x`(Node 24 LTS)로 진행해도 설계에 영향 없다. 그 경우 CLAUDE.md의 Node 버전만 고친다.

## 3. PostgreSQL 18 (PGDG 공식 저장소) 🧑

```bash
sudo apt install -y postgresql-common
sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh   # 엔터로 진행
sudo apt install -y postgresql-18 postgresql-contrib-18 2>/dev/null || sudo apt install -y postgresql-18
psql --version     # 18.x
sudo systemctl enable --now postgresql
```

DB와 계정 생성 (비밀번호는 직접 정하고 메모해 둔다):

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE itoc_owner LOGIN PASSWORD 'CHANGE_ME_owner';
CREATE ROLE itoc_app   LOGIN PASSWORD 'CHANGE_ME_app';
CREATE DATABASE itoc      OWNER itoc_owner ENCODING 'UTF8' TEMPLATE template0;
CREATE DATABASE itoc_test OWNER itoc_owner ENCODING 'UTF8' TEMPLATE template0;
\c itoc
CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;
\c itoc_test
CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;
SQL
```
- [ ] `psql "postgresql://itoc_owner:CHANGE_ME_owner@localhost/itoc" -c 'select version();'` 성공
- [ ] 테스트가 DB를 초기화할 수 있도록 itoc_test는 itoc_owner 소유로 둔다 (위 명령 그대로면 OK)
> 확장(extension)은 슈퍼유저가 미리 만들어 둬야 Claude의 마이그레이션이 sudo 없이 돈다.

## 4. 한글 폰트 + Playwright 의존성 (PDF 보고서·E2E용) 🧑

```bash
sudo apt install -y fonts-noto-cjk fonts-nanum
sudo npx -y playwright@latest install-deps chromium   # 시스템 라이브러리만 설치
```
- [ ] `fc-list | grep -i "Noto Sans CJK KR"` 결과 있음
> 브라우저 바이너리 자체는 나중에 Claude가 프로젝트 안에서 `pnpm exec playwright install chromium`으로 받는다(sudo 불필요).

## 5. nginx + 방화벽 🧑 (설치만, 설정 파일은 Claude가 `deploy/`에 작성)

```bash
sudo apt install -y nginx
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
sudo ufw --force enable
```
- [ ] Windows 브라우저에서 `http://<VM-IP>` 로 nginx 기본 페이지가 보임 → 네트워크 경로 OK

## 6. 부하 시험 도구 k6 🧑

```bash
sudo snap install k6
k6 version
```

## 7. 운영용 사용자·디렉터리 미리 만들기 🧑 (선택: 나중에 install.sh가 해도 됨)

```bash
sudo useradd --system --home /opt/itoc --shell /usr/sbin/nologin itoc
sudo mkdir -p /opt/itoc /etc/itoc /var/lib/itoc/attachments /var/backups/itoc
sudo chown -R itoc:itoc /opt/itoc /var/lib/itoc /var/backups/itoc
sudo chmod 750 /etc/itoc
```

## 8. Git + (선택) GitHub 🧑

```bash
git config --global user.name  "이름"
git config --global user.email "GitHub에 등록된 이메일"
git config --global init.defaultBranch main
```
- [ ] (선택) GitHub에 **비공개** 저장소 `itoc` 생성 → SSH 키 등록(`ssh-keygen -t ed25519` 후 공개키를 GitHub에 등록) 또는 `sudo apt install gh && gh auth login`
> 과제 제출물에 "Git 기록"이 있으므로 Claude에게 기능 단위로 커밋하도록 CLAUDE.md에 규칙을 넣어 두었다.

## 9. Claude Code CLI 🧑

```bash
curl -fsSL https://claude.ai/install.sh | bash
exec $SHELL -l          # PATH 반영
claude --version
claude doctor           # 설치 상태 점검
```
- [ ] 첫 실행 시 로그인 완료 (`claude` 실행 → 브라우저 인증. VM에 브라우저가 없으면 표시되는 URL을 Windows에서 열어 인증)

## 10. 프로젝트 폴더에 키트 배치 🧑

```bash
mkdir -p ~/itoc && cd ~/itoc && git init
# 이 키트의 파일을 다음 위치로 복사
#   CLAUDE.md                 → ~/itoc/CLAUDE.md
#   docs/*.md                 → ~/itoc/docs/
#   scripts/check-env.sh      → ~/itoc/scripts/check-env.sh
chmod +x scripts/check-env.sh
```

`.env`에 개발용 값 기입 (Git에 올리지 않음):
```
DATABASE_URL=postgresql://itoc_app:CHANGE_ME_app@localhost:5432/itoc
DATABASE_OWNER_URL=postgresql://itoc_owner:CHANGE_ME_owner@localhost:5432/itoc
TEST_DATABASE_URL=postgresql://itoc_owner:CHANGE_ME_owner@localhost:5432/itoc_test
SESSION_SECRET=<openssl rand -hex 32 결과>
ATTACHMENT_DIR=/home/<사용자>/itoc/.data/attachments
TZ=Asia/Seoul
```

## 11. 최종 점검 🧑

```bash
./scripts/check-env.sh
```
- [ ] 모든 항목 ✅ → VMware 스냅샷 `01-dev-ready` → `claude` 실행 (README의 "Claude CLI로 이어서 개발하기" 참고)

---

### 나중에 Claude가 만들고 사람이 sudo로 실행할 것 (Phase 6 운영 단계)

| 스크립트 | 하는 일 |
|---|---|
| `deploy/make-cert.sh` | 사내 CA·서버 인증서 생성 (`/etc/itoc/tls`) |
| `deploy/install.sh` | 빌드 산출물 배치, `/etc/itoc/itoc.env`, systemd 유닛·타이머 설치, nginx 사이트 활성화 |
| `deploy/backup.sh` / `restore.sh` | 백업·복원 (타이머에서 호출 / 수동 복원 시험) |

Windows에서는 `make-cert.sh`가 만든 `itoc-ca.crt`를 더블클릭 → "신뢰할 수 있는 루트 인증 기관"에 설치하면 경고 없이 HTTPS로 접속된다. (`C:\Windows\System32\drivers\etc\hosts`에 `<VM-IP> itoc.local` 추가)
