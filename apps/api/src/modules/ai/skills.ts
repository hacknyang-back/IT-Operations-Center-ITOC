import type { Tx } from '../tickets/service.ts';

/** 지금 승인된 파일 묶음의 해시. 승인 목록은 다음 단계에서 만든다. 그때까지는 승인된 스킬이 없다. */
export async function approvedHashes(_tx: Tx): Promise<ReadonlySet<string>> {
  return new Set();
}
