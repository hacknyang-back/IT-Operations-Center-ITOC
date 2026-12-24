# HackNyang ITOC · Atlas — 브랜드와 디자인 시스템

## 1. 정체성

| 항목 | 값 |
|---|---|
| 제품명 | **HackNyang ITOC** (IT Operations Center) |
| 마스코트 | **Atlas(아틀라스)** — 헤드셋을 쓴 은색 로봇 고양이, 인디고 눈, 네트워크 노드 배지 |
| 배지 문구 | **IT 운영·자산** / EN: *IT Ops & Assets* |
| 브랜드 색 | **인디고 `#5B5FEF`** (HSL 약 239°) — 보조 `#7478FF`(밝게), `#4347D9`(어둡게), 배경 남색 `#0C1426` |
| 의미 | 요청 처리(헤드셋)와 자산·IP 지도(노드 배지)를 함께 떠받치는 존재 |
| 제품군 내 자리 | 13번째 센터. 다른 센터 색(빨강 FAC, 파랑 KSC·DBOC, 시안 DAC·MFC, 노랑 DFC, 초록 LAC, 보라 KAC, 핑크 SOC, 라임 FRC, 틸 TAC, 주황 PVC)과 겹치지 않는 인디고 |

카드 원본: `docs/brand/hacknyang-itoc-atlas.svg`, `.png` (사람이 만든 공식 자산 — 수정 금지)

## 2. 자산 만들기 (Phase 1.5)

원본 카드 SVG의 마스코트 그룹(`<g transform="translate(58 22)" ...>`)만 떼어 다음을 만든다. 원본 파일은 그대로 두고 파생 파일만 추가한다.

| 파일 | 용도 |
|---|---|
| `apps/web/public/brand/atlas-mark.svg` | 사이드바 로고, 로그인 (마스코트 머리 + 배지) |
| `apps/web/public/brand/atlas-mark-mono.svg` | 작은 크기·인쇄용 단색 |
| `apps/web/public/favicon.svg`, `favicon-32.png`, `apple-touch-icon.png` | 파비콘 |
| `apps/web/public/brand/atlas-empty.svg` | 빈 상태 일러스트 |
| `docs/brand/ASSETS.md` | 파생 자산 목록, 원본 대비 무엇을 바꿨는지, 사용 위치 |

PDF 보고서 머리글에도 `atlas-mark-mono.svg`와 "HackNyang ITOC"를 넣는다.

## 3. 마스코트 사용 규칙

- **쓰는 곳**: 사이드바 로고, 로그인·`/trust` 페이지, 빈 상태(요청 0건 등), 화면당 안내 말풍선 **최대 1개**, PDF 보고서 머리글, README 헤더.
- **쓰지 않는 곳**: 반복되는 카드·표 행·KPI 타일 → **기능 아이콘** 사용(요청=티켓, 자산=노드, 보고서=차트 문서; 브랜드 카드의 3개 아이콘과 같은 계열).
- 성공·주의·위험은 마스코트 표정이 아니라 **상태 배지**(성공·주의·위험·정보 색 토큰)로 구분한다.
- 마스코트 색·비율을 바꾸지 않는다. 다크 테마에서도 같은 자산을 쓴다(배경 대비만 확인).

## 4. HackNyang Shared Foundation 1.3.0 (2026-12-17에 1.0.0, 2026-12-24에 1.3.0)

- 원본: `packages/hacknyang-shared-foundation/`(수정 금지). 확인: 공통 저장소의 `tools/vendor.py <폴더> --check` 또는 `pnpm test`.
- `apps/web/src/styles/brand-itoc.css`는 공식 색 다섯 자리만, 그 밖의 ITOC 값은 `tokens-itoc.css`(밀도·차트)와 `components-itoc.css`(화면)에 둔다.
- 브랜드 이름·마스코트·메뉴는 `apps/web/src/lib/nav.ts`의 어댑터로 공통 틀에 넘긴다.
- 디자인은 넷(Ember·클래식·아레나·한 화면)이고 브라우저마다 고른다. 아레나와 한 화면의 파일은 번들에 넣지 않고 `/hn/skins/`로 내보낸다(`apps/web/public/hn/`의 링크가 원본을 가리킨다). 고른 사람만 받는다.
- ITOC가 덮어쓴 Ember 규칙: 제목 위 요청번호를 항상 보이기, 여러 줄 입력의 모양, 긴 지표 값의 크기.

### 이전 방식: HackNyang Design System 1.0.0

1. 원본: `https://github.com/hacknyang-back/linux-administration-center` 의 `packages/hacknyang-design-system/` (LAC v1.1.0).
   - 사용자 GitHub 인증(`gh`)으로 읽는다: `gh repo clone hacknyang-back/linux-administration-center /tmp/lac -- --depth 1`
2. `packages/hacknyang-design-system/`에 **원본 그대로** 복사하고, 출처(저장소·커밋 SHA·날짜)를 `packages/hacknyang-design-system/UPSTREAM.md`에 기록한다. 원본 파일은 수정하지 않는다.
3. ITOC 전용 덮어쓰기: `apps/web/src/styles/brand-itoc.css`에서 브랜드 색 토큰만 인디고로 바꾼다 (라이트·다크 각각, 대비 4.5:1 확인).
4. React 연결: 디자인 시스템의 CSS 토큰(변수)을 Tailwind 테마에 매핑한다(`colors.primary = var(--…)` 형태). shadcn/ui 컴포넌트를 쓸 경우에도 색·간격·반경·그림자는 전부 디자인 시스템 토큰을 참조한다. 디자인 시스템에 이미 있는 컴포넌트(버튼·배지·카드·교육형 컴포넌트 등)는 그 클래스/구조를 우선 따른다. 충돌하면 디자인 시스템이 이긴다. 선택한 연결 방식을 `DECISIONS.md`에 기록.
5. 폰트: 디자인 시스템이 포함한 Pretendard·JetBrains Mono를 자체 호스팅 (외부 CDN 금지). 라이선스는 `NOTICE`에.
6. 밀도 2단계: `data-density="comfortable"`(직원 포털) / `"compact"`(IT 콘솔·대장). 디자인 시스템에 밀도 토큰이 없으면 덮어쓰기 파일에서 간격 토큰만 조정.
7. 테마·언어: `data-theme="light|dark"`(시스템 설정 따름 + 수동 전환 저장), i18n은 `react-i18next`, 번역 파일 `apps/web/src/i18n/{ko,en}/*.json`. 서버 오류 메시지도 코드 기반으로 두 언어 제공.
8. 교육형 컴포넌트(디자인 시스템 제공분)는 ITOC에서 "이 화면은 무엇을 하나요" 안내, 지표 정의 설명(데이터 출처 ⓘ), 첫 사용 가이드에 쓴다.

## 5. 검증

- UI 감사(라이트/다크 × 한/영 × 1440/768/390) 0건
- 외부 출처 요청 0 (폰트·아이콘 포함)
- 브랜드 색 대비: 본문 4.5:1, 큰 글자·아이콘 3:1 이상 (axe-core)
- `docs/brand/ASSETS.md`에 파생 자산과 사용 위치 기록
