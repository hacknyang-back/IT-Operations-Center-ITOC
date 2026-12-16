# v3 개정판 적용 방법 (Windows → VM → Claude CLI)

zip 안은 저장소 경로 그대로입니다. `~/itoc`에 풀면 `docs/` 아래로 바로 들어갑니다.

```
docs/MASTER_PROMPT.md        ← 덮어씀 (v3)
docs/QUALITY_GATES.md        ← 신규
docs/BRAND.md                ← 신규
docs/brand/hacknyang-itoc-atlas.svg / .png   ← Atlas 공식 카드
docs/upgrade-v3/UPGRADE.md   ← Claude CLI가 따를 적용 지침
docs/upgrade-v3/CLAUDE.v3.md ← CLAUDE.md 병합 기준 (CLAUDE.md는 직접 덮어쓰지 않음)
docs/upgrade-v3/DESIGN_PATCH.md
```
CLAUDE.md를 직접 덮어쓰지 않는 이유: Phase 0·1에서 Claude가 실제 명령어를 CLAUDE.md에 적어 두었기 때문에, 덮어쓰면 그게 사라집니다. 병합은 Claude에게 맡깁니다.

## 1. Windows PowerShell에서 VM으로 보내기

```powershell
cd $HOME\Downloads
scp .\itoc-v3.zip guru@192.168.111.123:~/
```
(파일 이름이 `itoc-v3 (1).zip`처럼 바뀌었다면 그 이름으로 바꿔서 입력)

## 2. VM에서 풀기

```bash
cd ~/itoc
git status                       # 깨끗한지 확인 (Phase 1 push 완료 상태)
unzip -o ~/itoc-v3.zip -d ~/itoc # docs/ 아래로 덮어쓰기
git status                       # 새/바뀐 파일 7~8개가 보이면 정상
```

## 3. Claude CLI에 넣을 프롬프트

지금 기다리고 있는 Claude CLI 세션에 그대로 붙여 넣습니다. 새 세션이어도 됩니다.

```
docs/upgrade-v3/UPGRADE.md를 읽고 그 순서대로 v3 개정을 적용해. CLAUDE.md는 덮어쓰지 말고 병합해. 적용과 커밋·push가 끝나면 5줄로 보고하고 멈춰. Phase 1.5는 내가 지시하면 계획부터 보여줘.
```

적용이 끝나고 보고를 확인한 뒤 다음 단계로 넘어갑니다.

```
Phase 1.5 진행해줘. Plan 모드로 계획부터 보여줘.
```

## 참고
- Phase 1.5에서 Claude가 LAC 저장소의 디자인 시스템을 `gh`로 받아옵니다. `gh auth status`가 로그인 상태여야 합니다.
- 저장소가 지금 공개 상태입니다. 비공개로 바꾸려면 GitHub › itoc › Settings › General 맨 아래 "Change repository visibility"에서 바꾸면 됩니다.
