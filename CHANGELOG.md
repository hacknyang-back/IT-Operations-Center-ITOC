# 변경 기록

[Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식, [SemVer](https://semver.org/lang/ko/)를 따른다. 아직 릴리스한 버전은 없다.

## [Unreleased] — 0.1.0-dev

### Added
- 아이디·비밀번호 로그인, 로그아웃, 비밀번호 변경. 첫 로그인 시 비밀번호 변경 강제
- 4개 역할(직원·IT 담당자·IT 팀장·IT 관리자)과 서버 권한 검사
- 5회 실패 시 10분 계정 잠금, IP당 로그인 시도 제한, 세션 12시간 만료
- 로그인·로그아웃·잠금·비밀번호 변경 감사 기록(수정·삭제 불가)
- 전체 DB 구조. 중복 IP, 서브넷 겹침, 자산 이중 지급을 DB가 차단
- 재현 가능한 샘플 데이터
- 사용자별 언어·테마 저장 위치와 예시 데이터 여부 설정(화면 적용은 Phase 1.5)

### Security
- [SECURITY.md](SECURITY.md)의 수정 이력 참고
