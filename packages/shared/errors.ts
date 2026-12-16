/** 로그인·비밀번호 변경을 이만큼 틀리면 LOCK_MINUTES 동안 잠근다. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 10;

/** 서버와 화면이 함께 쓰는 오류 표. 코드마다 HTTP 상태와 두 언어 문구를 한 번만 정한다. */
export const ERRORS = {
  // 화면에서만 생기는 오류
  NETWORK: {
    status: 0,
    ko: '서버에 연결할 수 없습니다.',
    en: 'Cannot reach the server.',
  },
  PASSWORD_MISMATCH: {
    status: 0,
    ko: '새 비밀번호가 서로 다릅니다.',
    en: 'The new passwords do not match.',
  },
  // 공통
  BAD_REQUEST: {
    status: 400,
    ko: '요청을 처리할 수 없습니다.',
    en: 'The request could not be processed.',
  },
  VALIDATION_ERROR: {
    status: 400,
    ko: '입력값을 확인해 주세요.',
    en: 'Please check your input.',
  },
  FORBIDDEN: {
    status: 403,
    ko: '권한이 없습니다.',
    en: 'You do not have permission.',
  },
  NOT_FOUND: {
    status: 404,
    ko: '요청한 대상을 찾을 수 없습니다.',
    en: 'The requested item was not found.',
  },
  VERSION_CONFLICT: {
    status: 409,
    ko: '다른 사용자가 먼저 수정했습니다. 새로고침한 뒤 다시 시도해 주세요.',
    en: 'Someone else changed this first. Refresh and try again.',
  },
  TOO_MANY_REQUESTS: {
    status: 429,
    ko: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    en: 'Too many requests. Please try again shortly.',
  },
  INTERNAL_ERROR: {
    status: 500,
    ko: '서버 오류가 발생했습니다.',
    en: 'A server error occurred.',
  },
  DB_UNAVAILABLE: {
    status: 503,
    ko: '데이터베이스에 연결할 수 없습니다.',
    en: 'Cannot connect to the database.',
  },
  // 인증
  UNAUTHENTICATED: {
    status: 401,
    ko: '로그인이 필요합니다.',
    en: 'Please sign in.',
  },
  INVALID_CREDENTIALS: {
    status: 401,
    ko: `아이디 또는 비밀번호가 올바르지 않습니다. ${MAX_FAILURES}회 틀리면 ${LOCK_MINUTES}분 동안 로그인할 수 없습니다.`,
    en: `Incorrect ID or password. After ${MAX_FAILURES} failed attempts, sign-in is blocked for ${LOCK_MINUTES} minutes.`,
  },
  PASSWORD_CHANGE_REQUIRED: {
    status: 403,
    ko: '비밀번호를 먼저 변경해 주세요.',
    en: 'Please change your password first.',
  },
  CSRF_INVALID: {
    status: 403,
    ko: '요청을 확인할 수 없습니다. 새로고침해 주세요.',
    en: 'The request could not be verified. Please refresh the page.',
  },
  CURRENT_PASSWORD_MISMATCH: {
    status: 400,
    ko: `현재 비밀번호가 올바르지 않습니다. ${MAX_FAILURES}회 틀리면 ${LOCK_MINUTES}분 동안 변경할 수 없습니다.`,
    en: `The current password is incorrect. After ${MAX_FAILURES} failed attempts, changes are blocked for ${LOCK_MINUTES} minutes.`,
  },
  PASSWORD_UNCHANGED: {
    status: 400,
    ko: '현재 비밀번호와 다른 비밀번호를 입력해 주세요.',
    en: 'Choose a password different from the current one.',
  },
} as const satisfies Record<string, { status: number; ko: string; en: string }>;

export type ErrorCode = keyof typeof ERRORS;
export const isErrorCode = (code: string): code is ErrorCode => Object.hasOwn(ERRORS, code);
