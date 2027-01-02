<div align="center">
  <img src="docs/brand/atlas.png" width="120" alt="Atlas, the cat of HackNyang ITOC: goggles and a headset, holding a phone and a globe">
  <h1>HackNyang ITOC · Atlas</h1>
  <p><strong>A web app where employees ask for IT help without signing in, and the IT team manages requests, devices, IP addresses and reports in one place.</strong></p>
  <p>ITOC is short for IT Operations Center. Atlas is the name of the cat that guides you.</p>
  <p>
    <a href="https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.4.0"><img src="https://img.shields.io/badge/version-1.4.0-5B5FEF" alt="version 1.4.0"></a>
    <img src="https://img.shields.io/badge/Ubuntu-22.04_LTS-E95420?logo=ubuntu&logoColor=white" alt="Ubuntu 22.04 LTS">
    <img src="https://img.shields.io/badge/Node.js-26-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 26">
    <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">
    <img src="https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 18">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="Apache License 2.0"></a>
  </p>
  <p><a href="https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.4.0"><b>v1.4.0 release</b></a> · <a href="#quick-install">Install and open</a> · <a href="#what-got-better-in-v140">What got better</a> · <a href="PROJECT_STATUS.md#로드맵">Roadmap</a> · <a href="DEV_LOG.md">Dev log</a> · <a href="README.md">한국어</a></p>
</div>

![Administrator dashboard, Ember light: received and completed today and this week, open, overdue and unassigned counts, progress per agent, overdue work](docs/images/dashboard-ember-light.webp)

<p align="center"><sub>The administrator dashboard in Korean, taken with sample data on v1.2.0; only the cat was replaced with the v1.2.1 drawing. Since v1.3.0 the menu on the left also has "AI security". The app can be switched to English.</sub></p>

## What it does

- **Takes requests.** Employees fill in location, department, name, extension and the problem. No account is needed: a request number and an access code show the progress.
- **Follows them to the end.** The IT team assigns an agent, talks with the employee, and records the solution and the time spent.
- **Keeps the records connected.** Requests are linked to who uses which device and IP address, so you can trace how an issue was resolved.
- **Teaches.** It is a complete example project for people who have studied Linux, networking, databases and the web: **design one service, build it, install it on a server and run it**. [For students](#for-students)

> **Not checked yet:** installing and upgrading v1.4.0 was only rehearsed in a temporary environment. The latest version installed from scratch on a clean Ubuntu 22.04 is v1.3.0. Windows 11 and real phones have not been tested. [Details](#security-and-what-was-tested)

## Quick install

**You need**: a new **Ubuntu 22.04 LTS (x86-64)** virtual machine or server, a normal account with sudo, and an internet connection. 2 CPUs, 4 GB of memory and 40 GB of disk or more are recommended.

> The setup script installs PostgreSQL and nginx, sets the time zone to Seoul and turns on the firewall (ufw). Use a **new practice virtual machine**, not a server that does other work. If SSH runs on a port other than 22, allow that port first or you will lose the connection.

Run this in a terminal, line by line from the top. Keep the folder name `~/itoc`.

```bash
# 1. get the source
sudo apt update && sudo apt install -y git
git clone --branch v1.4.0 https://github.com/hacknyang-back/IT-Operations-Center-ITOC.git ~/itoc
cd ~/itoc

# 2. prepare the server: Node.js, PostgreSQL, nginx and more
sudo bash scripts/setup-dev.sh

# 3. build the package (it must end with "✔ dist/itoc-1.4.0.tar.gz")
pnpm install
pnpm exec playwright install chromium          # for PDF reports
scripts/release/build.sh

# 4. install (it must print "✔ 설치를 마쳤습니다.", which means "installed")
sudo bash deploy/install.sh dist/itoc-1.4.0.tar.gz   # starts with sample data; add --empty for an empty start
```

- A `detached HEAD` notice in step 1 is fine. It means you have exactly v1.4.0.
- The check at the end of step 2 may report `SEED_PASSWORD` or `Claude CLI` as failed. That is fine: they are only used when you develop ITOC.
- **You cannot install from the source archive of the release.** Building the package needs the Git data, so use `git clone` as above.

**Open it**

1. On a PC in the same network, open `https://<server IP>` in a browser. You get the page where employees submit requests. The browser first shows a certificate warning, because the installer made its own internal certificate. It goes away after you [install the certificate on the PC](docs/OPERATIONS.md#windows-pc에-사내-인증서-설치).
2. For the IT team's side, choose **IT staff sign-in** at the top right. The ID is `admin`, and the password was generated at random during the installation. The command below shows it; you change it at the first sign-in.

```bash
sudo grep ADMIN_PASSWORD /etc/itoc/admin.env   # first password
sudo itoc doctor                               # full check
```

**Try this first**: submit a problem on the employee page and write down the request number and the access code (the code is shown only once). On the IT side open that request under **Requests & work** and assign an agent. Then enter the number and the code under **Check status** on the employee page to see what changed.

If you get stuck, see [common installation errors](docs/OPERATIONS.md#자주-나는-설치-오류). Backup, restore and troubleshooting are in the [operations guide](docs/OPERATIONS.md). Both are in Korean, and so are most of the documents linked below.

<details>
<summary><strong>Already using ITOC: upgrade and roll back</strong></summary>

```bash
cd ~/itoc && git fetch --tags && git checkout v1.4.0
pnpm install && scripts/release/build.sh
sudo bash deploy/upgrade.sh dist/itoc-1.4.0.tar.gz   # back up, change the database, switch over; rolls back by itself on failure
sudo systemctl start itoc-backup                     # the new script also checks the attachments
sudo itoc doctor
```

- The last backup may report a partial failure. It tells you about attachments that were already damaged before. [What to do then](docs/OPERATIONS.md#백업이-일부-실패했을-때)
- Refresh every page that was open.
- Back to the previous version: `sudo bash /opt/itoc/current/deploy/rollback.sh`. It does not roll back the data in the database. [Upgrade and rollback](docs/OPERATIONS.md#업그레이드와-롤백)

</details>

<details>
<summary><strong>Release files and SHA-256</strong></summary>

[v1.4.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.4.0) (2027-01-03) has a source archive and its checksum. They are **for reading and keeping**; to install, use `git clone` as above.

| File | SHA-256 |
|---|---|
| [itoc-1.4.0-source.tar.gz](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/download/v1.4.0/itoc-1.4.0-source.tar.gz) | `4835bd53216e8e0d9c2fe9ff0473b53713e3e9605e2949b7f66871f7388a7e38` |

The same value is in [SHA256SUMS](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/download/v1.4.0/SHA256SUMS). Put both files in one folder and run `sha256sum -c SHA256SUMS`; it must say `OK`.

</details>

<details>
<summary><b>Run it while changing the code (development)</b></summary>

After `setup-dev.sh` and `pnpm install`, choose a password for the sample accounts and start it.

```bash
echo 'SEED_PASSWORD=<10 characters or more>' >> .env
echo 'COOKIE_SECURE=false' >> .env     # the development server uses HTTP
pnpm db:reset                          # ⚠ wipes the development DB (itoc_dev) and loads sample data
pnpm dev                               # http://<server IP>:5173
```

`pnpm db:reset` is for development only. It refuses to run on the production DB (`itoc`), and a production installation does not need it.
To go on with Claude CLI: run `cd ~/itoc && claude` and type "PROJECT_STATUS.md를 읽고 이어서 진행해" ("read PROJECT_STATUS.md and continue").
The sample accounts are `agent01` (agent), `lead` (team lead) and `admin` (administrator), with the password you chose above.

</details>

## What got better in v1.4.0

Released on 2027-01-03 (KST). There are no new screens; it makes the things you need every day more solid.

| Before | Now |
|---|---|
| A backup did not tell you when an attachment was missing or damaged | Every attachment is compared with the record in the database. If some are bad, the database and the good attachments are still saved, the bad ones are listed with the reason, and the backup ends as failed |
| The backup before an upgrade did not check the attachments either | If that backup partly fails, the upgrade stops and tells you what to do. This applies to upgrades made from v1.4.0 onwards |
| If a request was reassigned while a page was loading, permissions and content could be out of step | Both are read as of the same moment |
| Live updates stopped when the connection to the database dropped silently | They reconnect by themselves |
| On a phone, four lists could not be searched once the keyboard was closed | The request, asset, employee and IP lists have a search button |
| Any agent who could open a request saw every question colleagues had asked each other in it | Only the current agent, the people who asked or answered, team leads and administrators see them |

The full list and the reasons: [changelog](CHANGELOG.md). Older releases: [what changed in earlier versions](#what-changed-in-earlier-versions).

## Roadmap and development records

- **What comes next**: [roadmap](PROJECT_STATUS.md#로드맵) · [next steps](PROJECT_STATUS.md#다음-할-것) · [still to be checked by hand](docs/TO_VERIFY.md)
- **How it was made**: [dev log](DEV_LOG.md) · [decisions](docs/DECISIONS.md) · [changelog](CHANGELOG.md)
- **What was checked and what was not**: [summary below](#security-and-what-was-tested) · [verification record](VERIFICATION.md)

---

The details start here. <a href="#main-features">Features</a> · <a href="#how-a-request-is-handled">Flow</a> · <a href="#screens">Screens</a> · <a href="#ai-security">AI security</a> · <a href="#architecture">Architecture</a> · <a href="#for-students">For students</a> · <a href="#security-and-what-was-tested">Security & tests</a> · <a href="#what-changed-in-earlier-versions">Earlier versions</a> · <a href="#documents-and-license">Documents & license</a>

## Main features

| | |
|---|---|
| **Requests without an account** | Employees submit location, department, name, extension and the problem. With the request number and access code they follow the progress, reply, confirm the solution or reopen the request. |
| **Requests and work** | Assign, work, put on hold, resolve, and record the time spent. Phone requests and the team's own work are kept in the same place. Click a number above the list to get that list. |
| **Chat window** | Talk with the employee without leaving the request. Photos open right away, drafts are kept, new messages appear at once. Internal notes look different, and the server never sends them to the employee. |
| **Ask a colleague** | Ask a colleague inside the request. The answer counts as work of the person who answered. Only the current agent, the people who asked or answered, team leads and administrators see it. |
| **Seat map** | See who sits where on each floor with which device and IP, and find a seat by name, department, IP or device. |
| **Phone** | Away from the desk, the IT team can check, assign, chat and resolve with one hand. |
| **Asset ledger** | Hand-out, return and history of PCs, laptops, printers, servers and network devices. Import many at once from CSV. |
| **IP, VLAN and subnet ledger** | An address map and suggestions for free IPs. The database blocks duplicate IPs and overlapping subnets. It works on the data in the ledger and does not scan the real network. |
| **AI security** | Employees check the AI settings of their own PC and report incidents. On developer PCs a guard blocks AI skills the IT team has not approved and commands that delete whole folders, and reports to ITOC only what it really blocked. [What it cannot block](docs/AI_SECURITY.md) is written down too. |
| **Dashboard and reports** | Every number opens the list behind it, and the same calculation makes the Excel, CSV and PDF files. |
| **Working together** | If several people edit the same device, IP or request, the app tells you what was saved first, so nobody overwrites it unknowingly. |
| **Permissions and audit log** | The server checks the permissions of agents, team leads and administrators. The audit log cannot be edited or deleted. |
| **Four designs, Korean and English** | Ember, Classic, Arena and One screen, each in light and dark. |
| **Operations tools** | Installation, upgrades that roll back on failure, daily backups, a check that compares the attachments and reports bad ones, restore tests, and the `itoc doctor` check. |

## How a request is handled

```mermaid
flowchart LR
  A["Employee<br>reports a problem"] --> B["Request number +<br>access code"]
  B --> C["IT team<br>assigns an agent"]
  C --> D["In progress<br>device, IP, time spent"]
  D -->|waiting for parts or others| H["On hold"]
  H --> D
  D --> E["Resolved<br>solution recorded"]
  E -->|"employee confirms, or after 7 days (adjustable)"| F["Closed"]
  E -->|happens again| D
  F --> G["Dashboard and reports"]
```

The allowed status changes are defined in one file, [`ticketTransitions.ts`](packages/shared/ticketTransitions.ts). The server refuses any other change.

## Screens

The pictures show the Korean interface.

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/intake.webp" alt="The IT support form employees use without signing in"><br><b>Employee form</b> — five fields, no sign-in</td>
    <td width="50%" align="center"><img src="docs/images/requests.webp" alt="List of requests and work, filtered by status, priority and agent"><br><b>Requests & work</b> — click a number to get that list</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/chat.webp" alt="Chat window over a request: round bubbles for the employee, a dashed note for internal memos"><br><b>Chat window</b> — move it, resize it; notes look different</td>
    <td width="50%" align="center"><img src="docs/images/seats.webp" alt="Map of one floor with the employee and IP of each seat, and the devices of the selected seat"><br><b>Seat map</b> — find by name, department, IP or device</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/request-detail.webp" alt="Request details with status, internal notes, time spent and the requester"><br><b>Request details</b> — work, chat, time spent</td>
    <td width="50%" align="center"><img src="docs/images/assets.webp" alt="Asset ledger with asset number, status, user, location and warranty end"><br><b>Asset ledger</b> — who has what, warranty end</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/network.webp" alt="Address map of subnet 10.10.10.0/24 and suggested free IPs"><br><b>IP ledger</b> — address map and free IPs</td>
    <td width="50%" align="center"><img src="docs/images/reports.webp" alt="Received, completed and time spent for a period, by agent and by type"><br><b>Reports</b> — Excel, CSV, PDF</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/dashboard-ember-dark.webp" alt="Administrator dashboard in Ember dark"><br><b>Ember dark</b></td>
    <td width="50%" align="center"><img src="docs/images/dashboard-classic-light.webp" alt="Administrator dashboard in Classic light"><br><b>Classic light</b></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/dashboard-arena-dark.webp" alt="Administrator dashboard in Arena dark"><br><b>Arena dark</b></td>
    <td width="50%" align="center"><img src="docs/images/dashboard-dense-light.webp" alt="Administrator dashboard in One screen light"><br><b>One screen light</b> — more at a glance</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/phone-list.webp" width="30%" alt="Request list on a phone with the menu at the bottom">
  <img src="docs/images/phone-detail.webp" width="30%" alt="Request details on a phone with the chat, hold and resolve buttons at the bottom">
  <img src="docs/images/phone-chat.webp" width="30%" alt="Chat window using the whole phone screen"><br>
  <b>Phone</b> — check, assign, chat and resolve with one hand
</p>

These are **real screens of v1.2.0** with sample data; only the mascot was replaced with the v1.2.1 drawing. They do not show the phone search buttons added in v1.4.0 or the "AI security" menu added in v1.3.0. The IP addresses are private sample ranges.

### AI security

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/images/ai-home.webp" alt="The Using AI tab: disconnect and call first, then the manual, the PC check and the incident report"><br><b>"Using AI" tab for employees</b> — urgent cases first</td>
    <td width="50%" align="center"><img src="docs/images/ai-check-result.webp" alt="Check result with normal, caution, danger or could not check for each item"><br><b>Check result</b> — what it could not see says so</td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/images/ai-security-blocks.webp" alt="List of what the guard blocked: reason, tool, skill and PC"><br><b>Blocked</b> — only what was really blocked</td>
    <td width="50%" align="center"><img src="docs/images/ai-report.webp" alt="Preview of the AI security report for management, including what the report cannot tell"><br><b>One page for management</b> — with what it cannot tell</td>
  </tr>
</table>

```mermaid
flowchart LR
  E["Employee PC<br>check program (read only)"] -->|result with a one-time code| I["ITOC"]
  D["Developer PC<br>guard (blocks here)"] -->|what it blocked| I
  I -->|approved list| D
  T["IT team"] -->|approves skills| I
```

ITOC sends no commands to PCs and does not inspect them remotely. The pictures were taken with sample data on 2026-12-28, while v1.3.0 was being made. On Windows the check program was tested on Windows Server 2022 and Windows 10, and the guard on Windows Server 2022. Windows 11, and the guard on Windows 10, have not been tested (NOT RUN). To show it in class, follow the [demo guide](docs/AI_SECURITY_DEMO.md).

## Architecture

```mermaid
flowchart LR
  U["Browser<br>employees, IT team"] -->|HTTPS 443| N["nginx<br>static pages, security headers"]
  N -->|/api| A["itoc-api (systemd)<br>Fastify, 127.0.0.1:3000"]
  A --> P[("PostgreSQL 18")]
  A --> F["Attachments<br>/var/lib/itoc"]
  A --> C["Chromium<br>makes PDFs"]
  T["itoc-backup.timer<br>daily at 02:00"] --> P
  T --> B["/var/backups/itoc<br>kept for 14 days"]
```

It was designed for a company with 200 employees and an IT team of six. Everything runs on one Ubuntu server. While running it uses no external CDN, web fonts or external APIs.

| Area | Technology |
|---|---|
| Screens | React 19, Vite, TanStack Router and Query, Tailwind CSS, HackNyang Shared Foundation |
| Server | Node.js 26, Fastify 5, Zod, Drizzle ORM |
| Data | PostgreSQL 18 (EXCLUDE constraints, triggers) |
| Operations | systemd, nginx, ufw, internal CA certificate |
| Checks | Vitest, Playwright, axe, k6, oxlint, Semgrep, Gitleaks, OWASP ZAP, ClamAV |

```text
apps/api          server: request, asset, network and report modules, with tests
apps/web          screens: routes, components, Korean and English text
packages/shared   permissions, status changes and validation rules used by both
db/migrations     history of database changes
deploy            install, upgrade, backup and restore scripts, nginx and systemd settings
e2e, scripts      browser tests, package build, security checks
perf              load tests with concurrent users
docs              design, operations and study documents
```

## For students

The [**student project guide**](docs/STUDENT_PROJECT_GUIDE.md) (Korean) explains how to turn this project into your own portfolio.

- From a problem at work to requirements, permissions, tables, API and screens
- Installing on a Linux server and running it as a service
- Tidying up GitHub and explaining the project in an interview
- Changing the topic: a school computer room, hospital devices, security checks and more

## Security and what was tested

These are records of automated checks the project ran itself, not a certification or a penetration test by an outside organization. **Each check looked at a different version of the code.**

| Check | Verdict | Code that was checked |
|---|---|---|
| Type check, 420 unit and API tests, 53 browser tests (including two people working at once) | PASS | v1.4.0 (2027-01-03) |
| Rehearsal of install, upgrade, rollback, backup and restore (temporary environment) | PASS | v1.4.0 (2027-01-03) |
| Audit of every screen (accessibility, width, language) | PASS | v1.3.0 (2026-12-29). For v1.4.0 only the five screens that changed |
| Load test: 10 users for 10 minutes | PASS | v1.2.0 (2026-12-25) |
| Load test: 30 users for 5 minutes | PASS | v1.1.0 (2026-12-23) |
| 10 of 15 security areas (static analysis, packages, secrets, ZAP, permissions, input, sessions and more) | PASS | v1.3.0 (2026-12-29) |
| The other 5 areas (malware in attachments, ports, isolation, installed files, HTTPS and backup on a production server) | BLOCKED, NOT TESTED | Needs a server with ITOC installed and root access. Last PASS: `6392710` (2026-12-17) |

The check program and the guard of AI security were tested on Ubuntu and Windows Server 2022. After v1.3.0 was released (2026-12-29) the owner of this repository went from installation through all five exercises on a clean Ubuntu 22.04 and ran the corrected check program on Windows 10. Windows 11, and the corrected guard on a real Windows, have not been run yet (NOT RUN).

The Security & Trust page of the app (`/trust`) shows the security results of v1.3.0 and says that the running build does not match the code that was checked. What people still have to check by hand is in [docs/TO_VERIFY.md](docs/TO_VERIFY.md).

Details: [verification record](VERIFICATION.md) and [security results](docs/SECURITY_AND_TRUST.md). Reporting a vulnerability and known limits: [SECURITY.md](SECURITY.md).

## What changed in earlier versions

<details>
<summary><strong>v1.0.0 to v1.3.0</strong></summary>

| Version | Released | What changed |
|---|---|---|
| [v1.3.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.3.0) | 2026-12-29 | AI security: PC check for employees, guard for developer PCs, skill approval and block records, report for management |
| [v1.2.1](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.2.1) | 2026-12-26 | Atlas became the round cat. No change in features |
| [v1.2.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.2.0) | 2026-12-25 | Chat window, ask a colleague, live updates, seat map, phone menu, four designs |
| [v1.1.1](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.1.1) | 2026-12-23 | Fixed 20 weaknesses found in a security review |
| [v1.1.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.1.0) | 2026-12-23 | Fixed duplicates, lost data and errors when several people work at once |
| [v1.0.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.0.0) | 2026-12-17 | First release |

The dates follow the [changelog](CHANGELOG.md), which has the details of each version.

</details>

## Documents and license

- **License**: [Apache License 2.0](LICENSE). The licenses of the shared design and fonts are in [NOTICE](NOTICE).
- **Copyright**: Copyright 2026 HackNyang

| Document (Korean) | Contents |
|---|---|
| [Operations guide](docs/OPERATIONS.md) | Install, upgrade, backup and restore, troubleshooting |
| [Student project guide](docs/STUDENT_PROJECT_GUIDE.md) | Study order, portfolio, interviews |
| [Design](docs/DESIGN.md) · [Decisions](docs/DECISIONS.md) | Data structure, permissions, metrics and the reasons |
| [To be checked by hand](docs/TO_VERIFY.md) | What automated tests could not cover, and known limits |
| [Feature list](docs/FEATURE_INVENTORY.md) · [Convenience features](docs/CONVENIENCE.md) | Screen, API and test of each feature, and why some were left out |
| [AI security](docs/AI_SECURITY.md) · [Demo guide](docs/AI_SECURITY_DEMO.md) · [Windows tests](docs/AI_SECURITY_WINDOWS_TEST.md) · [Linux tests](docs/AI_SECURITY_LINUX_TEST.md) | What the guard blocks and cannot block, the order for a class, test steps |
| [Changelog](CHANGELOG.md) · [Project status](PROJECT_STATUS.md) · [Dev log](DEV_LOG.md) | Release contents and how it was developed |
