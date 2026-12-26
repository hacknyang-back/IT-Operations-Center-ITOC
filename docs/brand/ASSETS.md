# Atlas(아틀라스) 그림의 출처와 파생 자산

| | |
|---|---|
| 원본 | 핵냥 홈페이지(https://hacknyang-back.github.io/)의 `img/face/atlas.webp`, Atlas 카드에 쓰는 그림. 2026-12-26에 그대로 받아 `docs/brand/atlas-card.webp`로 둔다. 홈페이지는 프로젝트 소유자가 준 냥이 사무실 그림에서 자른 것이다. |
| 모습 | 지구본 눈이 비치는 고글과 헤드셋을 쓰고 전화기와 지구본을 든 갈색 줄무늬 고양이 |
| 만드는 법 | `python3 scripts/brand_crop.py`가 홈페이지와 같은 굵기와 색(`#6a5cff`, `#3b2519`)의 둥근 테두리를 두르고 줄인다. 고양이를 다시 그리거나 색을 바꾸지 않는다. |
| 브라우저 탭 | 32px에서 알아보도록 얼굴을 가까이 잡는다(`FACE`). 그 범위가 원본 위로 8px 넘어가 맨 윗줄 픽셀을 늘려 채운다. |
| 이전 | v1.2.0까지는 헤드셋을 쓴 은색 로봇 고양이(`hacknyang-itoc-atlas.svg`, `.png`와 거기서 만든 SVG)를 썼다. 제품과 홈페이지의 고양이를 같게 하려고 바꾸었고 옛 파일은 지웠다(v1.2.0 태그에 남아 있다). |

## 파일

| 파일 | 크기 | SHA-256 | 쓰는 곳 |
|---|---|---|---|
| `docs/brand/atlas-card.webp` | 300×300, 사각 | `00c5f8cf4f6b07cefe929ae950246ad9c6abd347d3194927f093536df1669d0f` | 아래 모두의 원본 |
| `apps/web/public/brand/atlas-176.png` | 176×176, 둥근 카드 | `64966a7e62b7cd16172c20ac5caf5af11043831c61a20dd141b23657820f6bb8` | 메뉴, 로그인, 직원 화면 머리, `/trust` |
| `apps/web/public/brand/atlas-352.png` | 352×352, 둥근 카드 | `3076514902d009102997bf3b206baa7aad6857f219cfa68424a6e186ec37142e` | 빈 화면, 404·오류 화면 |
| `apps/web/public/favicon-32.png` | 32×32, 얼굴 가까이 | `3cc0d99423a67eb8b42c45a2130fe3162f744b0e728b387e983d33b9323e03b4` | 브라우저 탭 |
| `apps/web/public/apple-touch-icon.png` | 180×180, 테두리 없는 사각(휴대폰이 모서리를 둥글린다) | `b82a015c2aeb8f7f5ce0bce018f7f5849e169938ba0d59d2fef4f495dded66af` | 휴대폰 홈 화면 |
| `docs/brand/atlas.png` | 352×352, 둥근 카드 | `3076514902d009102997bf3b206baa7aad6857f219cfa68424a6e186ec37142e` | README 머리 |
