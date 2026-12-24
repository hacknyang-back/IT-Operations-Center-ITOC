import { useState } from 'react';

/** 쓰던 글. 다른 화면에 다녀오거나 새로고침해도 이 탭에 남고, 로그아웃하거나 다른 사람이 로그인하면 지운다. */
const PREFIX = 'itoc.draft.';

export function useDraft(key: string) {
  const [text, setText] = useState(() => sessionStorage.getItem(PREFIX + key) ?? '');
  const set = (value: string) => {
    setText(value);
    if (value) sessionStorage.setItem(PREFIX + key, value);
    else sessionStorage.removeItem(PREFIX + key);
  };
  return [text, set] as const;
}

/** owner의 것만 남기고 지운다. owner가 없으면 모두 지운다. */
export function dropDrafts(owner?: string) {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith(PREFIX) && (owner === undefined || !key.startsWith(`${PREFIX}${owner}.`)))
      sessionStorage.removeItem(key);
}

/** 직원 화면의 쓰던 답글 */
export const portalDraft = (ticketNo: string) => `portal.${ticketNo}`;
export const dropDraft = (ticketNo: string) =>
  sessionStorage.removeItem(PREFIX + portalDraft(ticketNo));
