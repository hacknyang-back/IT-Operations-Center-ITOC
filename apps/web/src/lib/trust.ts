import { trustReport, type Verdict } from '@itoc/shared';
import { queryOptions } from '@tanstack/react-query';
import i18n from '@/i18n';
import { apiGet } from './api';

/** 보안 점검 결과. 로그인 없이 받는 정적 파일이라 민감한 내용이 없다. */
export const trustQuery = queryOptions({
  queryKey: ['trust'],
  queryFn: () => apiGet('/security-trust.json', trustReport),
  staleTime: 5 * 60_000,
});

export const pick = (text: { ko: string; en: string }) =>
  i18n.language === 'en' ? text.en : text.ko;

export const VERDICT_TONE: Record<Verdict, string> = {
  FAIL: 'err',
  BLOCKED: 'warn',
  NOT_TESTED: 'warn',
  RETEST_NEEDED: 'warn',
  ACCEPTED_RISK: 'brand',
  PASS: 'ok',
};
