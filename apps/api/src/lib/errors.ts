import { type ErrorCode, ERRORS } from '@itoc/shared';

/** 사용자에게 그대로 보여줄 수 있는 오류. 상태와 문구는 공용 오류 표에서 온다. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;
  constructor(code: ErrorCode, details?: unknown) {
    super(ERRORS[code].ko);
    this.code = code;
    this.statusCode = ERRORS[code].status;
    this.details = details;
  }
}
