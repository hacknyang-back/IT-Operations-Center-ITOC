# 출처

| 항목 | 값 |
|---|---|
| 저장소 | https://github.com/hacknyang-back/linux-administration-center (Apache-2.0) |
| 커밋 | `a6796435e116ca8a5b9fc583118b2e0bda5b15fd019bb2825ac6b93039c120b3` (2026-12-13) |
| 버전 | 1.0.0 |
| 가져온 날짜 | 2026-12-16 |

- `packages/hacknyang-design-system/` 전체를 그대로 복사했다. **이 폴더의 파일은 수정하지 않는다.** ITOC 전용 값은 `apps/web/src/styles/brand-itoc.css`에 둔다.
- `fonts/`의 글꼴과 라이선스 파일은 같은 커밋의 `lac/static/vendor/fonts/`에서, `LICENSE`와 `NOTICE`는 저장소 루트에서 가져왔다(`fonts/README.md`, `LICENSES.md`의 안내).
- 이 파일(`UPSTREAM.md`)만 ITOC에서 추가했다.
- `packages/shared/designSystem.test.ts`가 `SHA256SUMS`와 대조해 수정 여부를 검사한다.
