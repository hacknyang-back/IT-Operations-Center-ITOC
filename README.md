<div align="center">
  <img src="docs/brand/atlas.png" width="120" alt="HackNyang ITOC 의 고양이 Atlas(아틀라스): 고글과 헤드셋을 쓰고 전화기와 지구본을 든 모습">
  <h1>HackNyang ITOC · Atlas</h1>
  <p><strong>직원은 로그인 없이 IT 도움을 요청하고, IT팀은 요청·장비·IP·보고서를 한곳에서 관리하는 웹 프로그램입니다.</strong></p>
  <p>ITOC는 IT Operations Center의 줄임말이고, Atlas(아틀라스)는 안내하는 고양이의 이름입니다.</p>
  <p>
    <a href="https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.4.0"><img src="https://img.shields.io/badge/version-1.4.0-5B5FEF" alt="버전 1.4.0"></a>
    <img src="https://img.shields.io/badge/Ubuntu-22.04_LTS-E95420?logo=ubuntu&logoColor=white" alt="Ubuntu 22.04 LTS">
    <img src="https://img.shields.io/badge/Node.js-26-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 26">
    <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
    <img src="https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 18">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache License 2.0"></a>
  </p>
  <p><a href="https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.4.0"><b>v1.4.0 릴리스</b></a> · <a href="#빠른-설치">설치하고 열기</a> · <a href="#v140에서-좋아진-것">좋아진 것</a> · <a href="PROJECT_STATUS.md#로드맵">로드맵</a> · <a href="DEV_LOG.md">개발 일지</a> · <a href="README.en.md">English</a></p>
</div>

![관리자 대시보드(Ember 라이트): 오늘과 이번 주의 접수·완료, 미완료·지연·미배정 건수, 담당자별 진행, 지연된 업무](docs/images/dashboard-ember-light.webp)

<p align="center"><sub>관리자 대시보드입니다. 예시 데이터를 넣고 v1.2.0에서 찍은 화면이며, 고양이 그림만 v1.2.1의 것으로 바꿨습니다. v1.3.0부터는 왼쪽 메뉴에 "AI 보안"이 더 있습니다.</sub></p>

## 무엇을 하나요

- **요청을 받습니다.** 직원은 위치, 부서, 이름, 내선, 문제 내용만 적습니다. 계정은 필요 없고, 요청번호와 확인코드로 진행 상황을 봅니다.
- **끝까지 처리합니다.** IT팀은 담당자를 정하고, 직원과 대화하고, 해결한 내용과 걸린 시간을 남깁니다.
- **기록을 이어 봅니다.** 누가 어떤 장비와 IP를 쓰는지가 요청과 이어져 있어, 장애를 어떻게 처리했는지 따라갈 수 있습니다.
- **배웁니다.** 리눅스·네트워크·데이터베이스·웹을 배운 사람이 **하나의 서비스를 설계하고, 만들고, 서버에 설치해 운영하는 과정**을 처음부터 끝까지 볼 수 있게 만든 완성형 예제 프로젝트입니다. [학생을 위한 안내](#학생을-위한-안내)

> **아직 확인하지 않은 것:** v1.4.0의 설치와 업그레이드는 임시 환경에서 예행만 했습니다. 깨끗한 Ubuntu 22.04에 처음부터 설치해 본 가장 최근 버전은 v1.3.0입니다. Windows 11과 실제 휴대폰에서는 시험하지 않았습니다. [자세히](#보안과-검증-범위)

## 빠른 설치

**준비물**: 새 **Ubuntu 22.04 LTS(x86-64)** 가상 머신이나 서버, sudo를 쓸 수 있는 일반 계정, 인터넷 연결. CPU 2개, 메모리 4GB, 디스크 40GB 이상을 권장합니다.

> 준비 스크립트는 PostgreSQL과 nginx를 깔고, 시간대를 서울로 바꾸고, 방화벽(ufw)을 켭니다. 다른 일을 하는 서버 말고 **실습용 새 가상 머신**에 설치하세요. SSH를 22가 아닌 포트로 쓰면 그 포트를 먼저 허용해야 접속이 끊기지 않습니다.

터미널에서 위에서부터 한 줄씩 실행합니다. 폴더는 `~/itoc` 그대로 둡니다.

```bash
# 1. 소스 받기
sudo apt update && sudo apt install -y git
git clone --branch v1.4.0 https://github.com/hacknyang-back/IT-Operations-Center-ITOC.git ~/itoc
cd ~/itoc

# 2. 서버 준비: Node.js, PostgreSQL, nginx 등
sudo bash scripts/setup-dev.sh

# 3. 설치 묶음 만들기 ("✔ dist/itoc-1.4.0.tar.gz" 가 나와야 합니다)
pnpm install
pnpm exec playwright install chromium          # PDF 보고서용
scripts/release/build.sh

# 4. 설치하기 ("✔ 설치를 마쳤습니다." 가 나와야 합니다)
sudo bash deploy/install.sh dist/itoc-1.4.0.tar.gz   # 예시 데이터로 시작. 빈 상태로 시작하려면 끝에 --empty
```

- 1번에서 `detached HEAD`라는 안내가 나와도 괜찮습니다. v1.4.0 그대로를 받았다는 뜻입니다.
- 2번 끝의 점검에서 `SEED_PASSWORD`나 `Claude CLI`가 실패로 나와도 괜찮습니다. 코드를 고치며 개발할 때만 씁니다.
- **릴리스의 소스 압축 파일로는 설치할 수 없습니다.** 묶음을 만들 때 Git 정보가 필요하니 위처럼 `git clone`으로 받으세요.

**여는 법**

1. 같은 네트워크의 PC에서 브라우저로 `https://<서버 IP>`를 엽니다. 직원이 쓰는 접수 화면이 나옵니다. 처음에는 인증서 경고가 뜹니다. 설치할 때 만든 사내 인증서라서 그렇고, [인증서를 PC에 설치](docs/OPERATIONS.md#windows-pc에-사내-인증서-설치)하면 사라집니다.
2. IT팀 화면은 오른쪽 위의 **IT팀 로그인**으로 들어갑니다. 아이디는 `admin`이고, 비밀번호는 설치할 때 무작위로 만들어집니다. 아래 명령으로 보고, 첫 로그인에서 바꿉니다.

```bash
sudo grep ADMIN_PASSWORD /etc/itoc/admin.env   # 처음 비밀번호
sudo itoc doctor                               # 전체 점검
```

**처음 해 볼 것**: 접수 화면에서 문제를 하나 적어 접수하고, 요청번호와 확인코드를 적어 둡니다(확인코드는 한 번만 보입니다). IT팀 화면의 **요청·업무**에서 그 요청을 열어 담당자를 정해 보세요. 그다음 접수 화면의 **진행 조회**에 적어 둔 번호와 코드를 넣으면 무엇이 바뀌었는지 보입니다.

막히면 [자주 나는 설치 오류](docs/OPERATIONS.md#자주-나는-설치-오류)를, 백업과 복원, 장애 대응은 [운영 안내](docs/OPERATIONS.md)를 봅니다.

<details>
<summary><strong>이미 ITOC를 쓰고 있다면: 업그레이드와 되돌리기</strong></summary>

```bash
cd ~/itoc && git fetch --tags && git checkout v1.4.0
pnpm install && scripts/release/build.sh
sudo bash deploy/upgrade.sh dist/itoc-1.4.0.tar.gz   # 백업 → DB 변경 → 전환. 실패하면 자동으로 되돌린다
sudo systemctl start itoc-backup                     # 새 스크립트로 첨부까지 확인한다
sudo itoc doctor
```

- 마지막 백업에서 "일부 실패"가 나올 수 있습니다. 전부터 잘못돼 있던 첨부를 이제야 알려 주는 것입니다. [그때 할 일](docs/OPERATIONS.md#백업이-일부-실패했을-때)
- 열어 둔 화면은 모두 새로고침합니다.
- 바로 전 버전으로 되돌리기: `sudo bash /opt/itoc/current/deploy/rollback.sh`. DB의 내용은 되돌리지 않습니다. [업그레이드와 롤백](docs/OPERATIONS.md#업그레이드와-롤백)

</details>

<details>
<summary><strong>릴리스 파일과 SHA-256</strong></summary>

[v1.4.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.4.0)(2027-01-03)에는 소스 묶음과 체크섬이 있습니다. **읽기와 보관용**이고, 설치는 위의 `git clone`을 씁니다.

| 파일 | SHA-256 |
|---|---|
| [itoc-1.4.0-source.tar.gz](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/download/v1.4.0/itoc-1.4.0-source.tar.gz) | `4835bd53216e8e0d9c2fe9ff0473b53713e3e9605e2949b7f66871f7388a7e38` |

같은 값이 [SHA256SUMS](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/download/v1.4.0/SHA256SUMS)에도 있습니다. 두 파일을 같은 폴더에 받아 `sha256sum -c SHA256SUMS`를 실행하면 `OK`나 `성공`이 나와야 합니다.

</details>

<details>
<summary><b>코드를 고치며 실행하기 (개발)</b></summary>

`setup-dev.sh`와 `pnpm install`까지 마친 뒤, 예시 계정의 비밀번호를 정하고 실행합니다.

```bash
echo 'SEED_PASSWORD=<10자 이상>' >> .env
echo 'COOKIE_SECURE=false' >> .env     # 개발 서버는 HTTP라서 필요하다
pnpm db:reset                          # ⚠ 개발 DB(itoc_dev)를 지우고 예시 데이터를 넣는다
pnpm dev                               # http://<서버 IP>:5173
```

`pnpm db:reset`은 개발 전용입니다. 운영 DB(`itoc`)에는 실행되지 않으며, 운영 설치에는 필요하지 않습니다.
Claude CLI로 이어서 개발하기: `cd ~/itoc && claude`를 실행하고 "PROJECT_STATUS.md를 읽고 이어서 진행해"라고 입력합니다.
예시 계정은 `agent01`(담당자), `lead`(팀장), `admin`(관리자)이고 비밀번호는 위에서 정한 값입니다.

</details>

## v1.4.0에서 좋아진 것

2027-01-03에 나온 버전입니다. 새 화면은 없고, 매일 쓰는 데 필요한 것을 튼튼하게 고쳤습니다.

| 전에는 | 지금은 |
|---|---|
| 첨부가 없거나 망가져도 백업할 때 알려 주지 않았습니다 | 첨부를 하나하나 DB의 기록과 비교합니다. 잘못된 것이 있으면 DB와 멀쩡한 첨부는 남기고, 무엇이 왜 잘못됐는지 적고, 실패로 끝납니다 |
| 업그레이드 앞의 백업도 첨부가 온전한지 보지 않았습니다 | 백업이 일부 실패하면 멈추고 할 일을 알려 줍니다. v1.4.0이 설치된 뒤의 업그레이드부터입니다 |
| 화면을 읽는 도중에 담당자가 바뀌면 권한과 내용이 어긋날 수 있었습니다 | 둘 다 같은 시점의 것을 읽습니다 |
| DB와의 연결이 조용히 끊기면 실시간 알림이 멈췄습니다 | 스스로 다시 잇습니다 |
| 휴대폰의 목록 네 곳에서 자판을 닫으면 검색할 수 없었습니다 | 요청, 장비, 직원, IP 목록에 검색 단추가 있습니다 |
| 요청을 열 수 있는 담당자는 동료끼리 묻고 답한 것을 모두 봤습니다 | 지금 담당자, 묻거나 답한 사람, 팀장과 관리자만 봅니다 |

전체 목록과 까닭은 [변경 기록](CHANGELOG.md)에, 전에 나온 버전은 [지난 버전에서 달라진 것](#지난-버전에서-달라진-것)에 있습니다.

## 로드맵과 개발 기록

- **앞으로 할 일**: [로드맵](PROJECT_STATUS.md#로드맵) · [다음 할 것](PROJECT_STATUS.md#다음-할-것) · [사람이 직접 확인할 것](docs/TO_VERIFY.md)
- **만든 과정**: [개발 일지](DEV_LOG.md) · [결정 기록](docs/DECISIONS.md) · [변경 기록](CHANGELOG.md)
- **확인한 것과 못 한 것**: [아래 정리](#보안과-검증-범위) · [검증 기록](VERIFICATION.md)

---

여기부터는 자세한 설명입니다. <a href="#주요-기능">기능</a> · <a href="#요청이-처리되는-흐름">흐름</a> · <a href="#화면">화면</a> · <a href="#ai-보안">AI 보안</a> · <a href="#시스템-구조">구조</a> · <a href="#학생을-위한-안내">학습 안내</a> · <a href="#보안과-검증-범위">보안·검증</a> · <a href="#지난-버전에서-달라진-것">지난 버전</a> · <a href="#문서와-라이선스">문서·라이선스</a>

## 주요 기능

| | |
|---|---|
| **직원 간편 접수** | 계정 없이 위치·부서·이름·내선·문제 내용만 적어 접수합니다. 요청번호와 확인코드로 진행 상황을 보고, 답글·완료 확인·재오픈을 합니다. |
| **요청·업무 처리** | 배정, 처리, 보류, 해결과 작업 시간을 기록합니다. 전화 요청과 IT팀 자체 업무도 함께 관리합니다. 목록 위의 숫자를 누르면 바로 그 목록이 됩니다. |
| **대화창** | 요청을 떠나지 않고 직원과 대화합니다. 사진을 바로 보고, 쓰던 글이 남고, 새 말이 바로 뜹니다. 내부 메모는 모양부터 다르고 직원에게는 서버가 보내지 않습니다. |
| **동료에게 묻기** | 막히면 요청 안에서 동료에게 묻습니다. 답은 답한 사람의 실적으로 셉니다. 묻고 답한 내용은 지금 담당자, 묻거나 답한 사람, 팀장과 관리자만 봅니다. |
| **자리 배치도** | 층마다 누가 어떤 장비와 IP로 앉아 있는지 보고, 이름·부서·IP·장비로 자리를 찾습니다. |
| **휴대폰** | IT팀이 자리를 비워도 접수 확인, 배정, 대화, 완료까지 한 손으로 합니다. |
| **장비 대장** | PC·노트북·프린터·서버·네트워크 장비의 지급, 회수, 이력을 남기고 CSV로 한꺼번에 등록합니다. |
| **IP·VLAN·서브넷 대장** | 주소 맵과 빈 IP 추천을 제공합니다. 중복 IP와 서브넷 겹침은 데이터베이스가 막습니다. 대장에 등록된 데이터 기준이며 실제 네트워크를 탐지하지 않습니다. |
| **AI 보안** | 직원은 자기 PC의 AI 설정을 점검하고 사고를 신고합니다. 개발자 PC의 문지기는 IT팀이 승인하지 않은 AI 스킬과 폴더째 지우는 명령을 막고, 실제로 막은 것만 ITOC에 기록합니다. [무엇을 못 막는지](docs/AI_SECURITY.md)도 적었습니다. |
| **대시보드와 보고서** | 모든 숫자에서 근거 목록을 열 수 있고, 같은 계산으로 Excel·CSV·PDF를 만듭니다. |
| **함께 쓰기** | 같은 장비·IP·요청을 여러 명이 고치면 먼저 저장된 내용을 알려 주고, 모르고 덮어쓰지 않게 합니다. |
| **권한과 감사 로그** | IT 담당자·팀장·관리자의 권한을 서버에서 검사합니다. 감사 로그는 수정하거나 지울 수 없습니다. |
| **디자인 네 가지와 한국어/English** | Ember, 클래식, 아레나, 한 화면을 밝게·어둡게 바꿔 씁니다. |
| **운영 도구** | 설치, 실패하면 되돌아가는 업그레이드, 매일 백업, 첨부가 온전한지 비교하고 잘못된 것을 알리는 검사, 복원 시험, 점검 명령 `itoc doctor`를 제공합니다. |

## 요청이 처리되는 흐름

```mermaid
flowchart LR
  A["직원<br>문제 접수"] --> B["요청번호 +<br>확인코드 발급"]
  B --> C["IT팀<br>담당자 배정"]
  C --> D["처리 중<br>장비·IP 확인, 작업 시간"]
  D -->|부품·외부 대기| H["보류"]
  H --> D
  D --> E["해결<br>처리 결과 기록"]
  E -->|"직원 확인 또는 7일 경과(바꿀 수 있음)"| F["종결"]
  E -->|다시 발생| D
  F --> G["대시보드·보고서"]
```

허용되는 상태 변경은 [`ticketTransitions.ts`](packages/shared/ticketTransitions.ts) 한 파일에만 있고, 여기에 없는 변경은 서버가 거부합니다.

## 화면

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/intake.webp" alt="직원이 로그인 없이 쓰는 IT 지원 요청 양식"><br><b>직원 접수</b> — 로그인 없이 다섯 항목</td>
    <td width="50%" align="center"><img src="docs/images/requests.webp" alt="상태·우선순위·담당자로 거르는 요청·업무 목록"><br><b>요청·업무 목록</b> — 숫자를 누르면 그 목록</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/chat.webp" alt="요청 위에 떠 있는 대화창. 직원에게 보낸 말은 둥근 말풍선, 내부 메모는 점선 쪽지"><br><b>대화창</b> — 옮기고 크기를 바꾸고, 메모는 모양부터 다르게</td>
    <td width="50%" align="center"><img src="docs/images/seats.webp" alt="한 층의 자리마다 직원과 IP가 적힌 배치도와 고른 자리의 장비"><br><b>자리 배치도</b> — 이름·부서·IP·장비로 찾기</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/request-detail.webp" alt="처리 상태, 내부 메모, 작업 시간, 요청자 정보가 있는 요청 상세"><br><b>요청 상세</b> — 처리·대화·작업 시간</td>
    <td width="50%" align="center"><img src="docs/images/assets.webp" alt="자산번호, 상태, 사용자, 위치, 보증 만료일이 있는 장비 대장"><br><b>장비 대장</b> — 지급 현황과 보증 만료</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/network.webp" alt="서브넷 10.10.10.0/24의 주소 맵과 빈 IP 추천"><br><b>IP 대장</b> — 주소 맵과 빈 IP 추천</td>
    <td width="50%" align="center"><img src="docs/images/reports.webp" alt="기간별 접수·완료·작업 시간과 담당자별·유형별 집계"><br><b>보고서</b> — Excel·CSV·PDF</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/dashboard-ember-dark.webp" alt="Ember 다크 모드의 관리자 대시보드"><br><b>Ember 다크</b></td>
    <td width="50%" align="center"><img src="docs/images/dashboard-classic-light.webp" alt="클래식 라이트 모드의 관리자 대시보드"><br><b>클래식 라이트</b></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/dashboard-arena-dark.webp" alt="아레나 다크 모드의 관리자 대시보드"><br><b>아레나 다크</b></td>
    <td width="50%" align="center"><img src="docs/images/dashboard-dense-light.webp" alt="한 화면 라이트 모드의 관리자 대시보드"><br><b>한 화면 라이트</b> — 한눈에 더 많이</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/phone-list.webp" width="30%" alt="휴대폰의 요청 목록과 아래쪽 메뉴">
  <img src="docs/images/phone-detail.webp" width="30%" alt="휴대폰의 요청 상세. 대화창, 보류, 해결 버튼이 아래에 모여 있음">
  <img src="docs/images/phone-chat.webp" width="30%" alt="휴대폰에서 화면 전체를 쓰는 대화창"><br>
  <b>휴대폰</b> — 접수 확인, 배정, 대화, 완료까지 한 손으로
</p>

위의 화면은 예시 데이터로 실행해 찍은 **v1.2.0의 실제 화면**에서 마스코트 자리만 v1.2.1의 그림으로 바꾼 것입니다. v1.4.0에서 생긴 휴대폰의 검색 단추와 v1.3.0에서 생긴 "AI 보안" 메뉴는 보이지 않습니다. IP는 예시용 사설 대역입니다.

### AI 보안

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/ai-home.webp" alt="AI 사용 탭. 맨 위에 인터넷을 끊고 전화하라는 안내, 아래에 매뉴얼 보기, 내 PC 점검하기, 사고 신고하기"><br><b>직원의 "AI 사용" 탭</b> — 급한 사람이 먼저</td>
    <td width="50%" align="center"><img src="docs/images/ai-check-result.webp" alt="점검 결과 화면. 항목마다 정상, 주의, 위험, 확인 불가"><br><b>점검 결과</b> — 못 본 것은 "확인 불가"</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/ai-security-blocks.webp" alt="문지기가 막은 기록 목록. 까닭, 도구, 스킬 이름, PC"><br><b>막은 기록</b> — 실제로 막은 것만</td>
    <td width="50%" align="center"><img src="docs/images/ai-report.webp" alt="대표용 AI 보안 보고서 미리보기. PC 점검 상태, 막은 수, 이 보고서로 알 수 없는 것"><br><b>대표용 한 장</b> — 알 수 없는 것도 함께</td>
  </tr>
</table>

```mermaid
flowchart LR
  E["직원 PC<br>점검 프로그램(읽기만)"] -->|1회용 코드로 결과| I["ITOC"]
  D["개발자 PC<br>문지기(여기서 막는다)"] -->|막은 기록| I
  I -->|승인 목록| D
  T["IT팀"] -->|스킬 승인| I
```

ITOC는 PC에 명령을 내리지 않고 원격으로 검사하지도 않습니다. 화면은 v1.3.0을 만들던 2026-12-28에 예시 데이터로 찍었습니다. Windows에서는 점검 프로그램을 Windows Server 2022와 Windows 10에서, 문지기를 Windows Server 2022에서 시험했습니다. Windows 11 전체와 Windows 10의 문지기는 아직 시험하지 않았습니다(NOT RUN). 수업에서 차례로 보여 주려면 [시연 안내](docs/AI_SECURITY_DEMO.md)를 봅니다.

## 시스템 구조

```mermaid
flowchart LR
  U["브라우저<br>직원 · IT팀"] -->|HTTPS 443| N["nginx<br>정적 화면 · 보안 헤더"]
  N -->|/api| A["itoc-api (systemd)<br>Fastify · 127.0.0.1:3000"]
  A --> P[("PostgreSQL 18")]
  A --> F["첨부 파일<br>/var/lib/itoc"]
  A --> C["Chromium<br>PDF 생성"]
  T["itoc-backup.timer<br>매일 02:00"] --> P
  T --> B["/var/backups/itoc<br>14일 보관"]
```

직원 200명, IT팀 여섯 명인 회사를 생각하고 만들었습니다. Ubuntu 서버 한 대에서 모두 동작하며, 실행 중에 외부 CDN·웹폰트·외부 API를 쓰지 않습니다.

| 영역 | 기술 |
|---|---|
| 화면 | React 19, Vite, TanStack Router·Query, Tailwind CSS, HackNyang Shared Foundation |
| 서버 | Node.js 26, Fastify 5, Zod, Drizzle ORM |
| 데이터 | PostgreSQL 18 (EXCLUDE 제약, 트리거) |
| 운영 | systemd, nginx, ufw, 사내 CA 인증서 |
| 검사 | Vitest, Playwright, axe, k6, oxlint, Semgrep, Gitleaks, OWASP ZAP, ClamAV |

```text
apps/api          서버: 요청·자산·네트워크·보고서 모듈과 테스트
apps/web          화면: 라우트, 컴포넌트, 한국어/영어 문구
packages/shared   서버와 화면이 함께 쓰는 권한표·상태 변경표·검증 규칙
db/migrations     데이터베이스 구조 변경 이력
deploy            설치·업그레이드·백업·복원 스크립트, nginx·systemd 설정
e2e, scripts      브라우저 시험, 묶음 제작, 보안 점검
perf              동시 사용자 부하 시험
docs              설계·운영·학습 문서
```

## 학생을 위한 안내

[**학생 프로젝트 안내서**](docs/STUDENT_PROJECT_GUIDE.md)에서 이 프로젝트를 자기 포트폴리오로 바꾸는 방법을 설명합니다.

- 업무 문제를 요구사항, 권한, 테이블, API, 화면으로 옮기는 순서
- 리눅스 서버에 설치하고 서비스로 운영하는 방법
- GitHub 정리와 면접에서 설명하는 방법
- 학교 전산실, 병원 장비, 보안 점검 등으로 주제 바꾸기

## 보안과 검증 범위

직접 실행한 자동 검사의 기록이며 외부 기관의 인증이나 모의해킹이 아닙니다. 검사마다 **확인한 코드가 다릅니다.**

| 검사 | 판정 | 확인한 코드 |
|---|---|---|
| 타입 검사, 단위·API 테스트 420개, 브라우저 시험 53개(두 사람이 동시에 쓰는 시험 포함) | PASS | v1.4.0 (2027-01-03) |
| 설치·업그레이드·롤백·백업·복원 예행(임시 환경) | PASS | v1.4.0 (2027-01-03) |
| 전체 화면 감사(접근성·폭·언어) | PASS | v1.3.0 (2026-12-29). v1.4.0은 바뀐 화면 다섯 곳만 |
| 동시 사용자 부하 시험: 10명 10분 | PASS | v1.2.0 (2026-12-25) |
| 동시 사용자 부하 시험: 30명 5분 | PASS | v1.1.0 (2026-12-23) |
| 보안 점검 15개 분야 중 10개(정적 분석, 패키지, 비밀정보, ZAP, 권한, 입력, 세션 등) | PASS | v1.3.0 (2026-12-29) |
| 나머지 5개 분야(운영 서버의 첨부 악성코드·포트·격리·설치 파일·HTTPS·백업) | BLOCKED, NOT TESTED | ITOC가 설치된 운영 서버와 root 권한이 있어야 함. 마지막 PASS는 `6392710` (2026-12-17) |

AI 보안의 점검 프로그램과 문지기는 우분투와 Windows Server 2022에서 시험했습니다. 발행한 뒤(2026-12-29)에는 저장소 주인이 깨끗한 Ubuntu 22.04에서 설치부터 다섯 실습까지 마쳤고, 고친 점검 프로그램을 Windows 10에서 돌렸습니다. Windows 11, 그리고 고친 문지기를 진짜 Windows에서 돌리는 것은 아직 하지 않았습니다(NOT RUN).

앱의 보안 검증 화면(`/trust`)은 v1.3.0의 보안 점검 결과를 보이면서, 지금 도는 코드가 점검한 코드와 다르다는 "빌드 불일치"를 함께 알립니다. 사람이 직접 확인할 것은 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)에 모았습니다.

자세한 기록은 [검증 기록](VERIFICATION.md)과 [보안 점검 결과](docs/SECURITY_AND_TRUST.md), 취약점 신고와 알려진 한계는 [SECURITY.md](SECURITY.md)에 있습니다.

## 지난 버전에서 달라진 것

<details>
<summary><strong>v1.0.0부터 v1.3.0까지</strong></summary>

| 버전 | 나온 날 | 달라진 것 |
|---|---|---|
| [v1.3.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.3.0) | 2026-12-29 | AI 보안: 직원의 PC 점검, 개발자 PC의 문지기, 스킬 승인과 막은 기록, 대표용 보고서 |
| [v1.2.1](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.2.1) | 2026-12-26 | Atlas를 둥근 고양이 그림으로 바꿈. 기능은 그대로 |
| [v1.2.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.2.0) | 2026-12-25 | 대화창, 동료에게 묻기, 실시간 알림, 자리 배치도, 휴대폰 메뉴, 디자인 네 가지 |
| [v1.1.1](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.1.1) | 2026-12-23 | 보안 점검으로 찾은 약점 20건을 고침 |
| [v1.1.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.1.0) | 2026-12-23 | 여러 명이 동시에 쓸 때 생기던 중복·유실·오류를 고침 |
| [v1.0.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.0.0) | 2026-12-17 | 첫 공개 |

날짜는 [변경 기록](CHANGELOG.md)을 따랐고, 버전마다의 자세한 내용도 거기에 있습니다.

</details>

## 문서와 라이선스

- **라이선스**: [Apache License 2.0](LICENSE). 포함된 공통 디자인과 글꼴의 라이선스는 [NOTICE](NOTICE)에 있습니다.
- **저작권**: Copyright 2026 HackNyang

| 문서 | 내용 |
|---|---|
| [운영 안내](docs/OPERATIONS.md) | 설치, 업그레이드, 백업·복원, 장애 대응 |
| [학생 프로젝트 안내서](docs/STUDENT_PROJECT_GUIDE.md) | 학습 순서, 포트폴리오, 면접 |
| [설계](docs/DESIGN.md) · [결정 기록](docs/DECISIONS.md) | 데이터 구조, 권한, 지표와 그렇게 정한 이유 |
| [직접 확인할 것](docs/TO_VERIFY.md) | 자동 시험으로 확인하지 못한 것과 알려진 한계 |
| [기능 목록](docs/FEATURE_INVENTORY.md) · [편의 기능 표](docs/CONVENIENCE.md) | 기능별 화면·API·테스트, 편의 기능을 넣거나 넣지 않은 까닭 |
| [AI 보안](docs/AI_SECURITY.md) · [수업 시연 안내](docs/AI_SECURITY_DEMO.md) · [Windows 시험](docs/AI_SECURITY_WINDOWS_TEST.md) · [리눅스 시험](docs/AI_SECURITY_LINUX_TEST.md) | 문지기가 막는 것과 못 막는 것, 수업에서 보여 주는 순서, 따라 하는 시험 순서 |
| [변경 기록](CHANGELOG.md) · [프로젝트 상태](PROJECT_STATUS.md) · [개발 기록](DEV_LOG.md) | 릴리스 내용과 개발 과정 |
