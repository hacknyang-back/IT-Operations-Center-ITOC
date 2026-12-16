/** 사용자에게 그대로 보여줄 수 있는 오류. message는 한국어로 쓴다. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}
