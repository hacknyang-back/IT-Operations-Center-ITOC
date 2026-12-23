import { AppError } from './errors.ts';

/**
 * 메모리를 많이 쓰는 일을 한 번에 max개만 한다. 나머지는 온 순서대로 maxWaiting개까지 기다리고 그 뒤는 BUSY로 거절한다.
 * 자리는 이 서버 프로세스 안에서만 센다(API는 프로세스 하나로 실행한다).
 */
export function createGate(max: number, maxWaiting: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (running < max) running += 1;
    else if (waiting.length >= maxWaiting) throw new AppError('BUSY');
    // 끝난 일이 자리를 그대로 넘겨주므로 running은 바뀌지 않는다.
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
