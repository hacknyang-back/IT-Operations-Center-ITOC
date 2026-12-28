import {
  aiContext,
  type AiPlatform,
  checkCode,
  checkCodeIssued,
  checkDetail,
  type CheckListQuery,
  checkProgress,
  checkRow,
  listOf,
  pcList,
  type PcListQuery,
} from '@itoc/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { apiGet, apiSend } from './api';
import { pollEvery } from './live';
import { toQuery } from './tickets';

export const aiContextQuery = queryOptions({
  queryKey: ['ai-context'],
  queryFn: () => apiGet('/api/intake/ai/context', aiContext),
});

const PROGRAMS = {
  WINDOWS: { file: 'itoc-ai-check.ps1', prefix: '\ufeff', newline: '\r\n' },
  LINUX: { file: 'itoc-ai-check.sh', prefix: '', newline: '\n' },
} as const satisfies Record<AiPlatform, object>;

/** 1회용 코드를 받아 점검 프로그램에 넣고 파일로 저장한다. 프로그램 자체는 모두에게 똑같다. */
export async function downloadCheck(platform: AiPlatform) {
  const { file, prefix, newline } = PROGRAMS[platform];
  const res = await fetch(`/ai-check/${file}`);
  const text = await res.text();
  // 없는 파일이면 nginx가 화면(index.html)을 준다.
  if (!res.ok || !text.includes('__ITOC_CODE__')) throw new Error('점검 프로그램을 받지 못했다.');
  const issued = await apiSend('POST', '/api/intake/ai/check-codes', { platform }, checkCodeIssued);
  // 두 값 모두 정해진 모양이라 프로그램의 따옴표를 벗어날 수 없다.
  const filled = text
    .replace('__ITOC_SERVER__', new URL(location.href).origin)
    .replace('__ITOC_CODE__', checkCode.parse(issued.code))
    .replaceAll(/\r?\n/g, newline);
  // PowerShell 5.1은 BOM이 없으면 한글을 깨뜨린다.
  const url = URL.createObjectURL(
    new Blob([prefix + filled], { type: 'application/octet-stream' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return { ...issued, platform };
}

export const checkProgressQuery = (code: string) =>
  queryOptions({
    queryKey: ['ai-check-progress', code],
    queryFn: () => apiSend('POST', '/api/intake/ai/checks/progress', { code }, checkProgress),
    refetchInterval: (query) =>
      !query.state.data || query.state.data.state === 'WAITING' ? 3_000 : false,
    gcTime: 0,
  });

// 'ai'로 시작하는 열쇠는 결과가 들어올 때 바로 새로 읽는다(lib/live.ts).
export const pcsQuery = (search: PcListQuery) =>
  queryOptions({
    queryKey: ['ai', 'pcs', search],
    queryFn: () => apiGet(`/api/ai/pcs?${toQuery(search)}`, pcList),
    placeholderData: keepPreviousData,
    refetchInterval: pollEvery(60_000),
  });
export const checksQuery = (search: CheckListQuery) =>
  queryOptions({
    queryKey: ['ai', 'checks', search],
    queryFn: () => apiGet(`/api/ai/checks?${toQuery(search)}`, listOf(checkRow)),
    placeholderData: keepPreviousData,
    refetchInterval: pollEvery(60_000),
  });
export const checkQuery = (id: number) =>
  queryOptions({
    queryKey: ['ai', 'check', id],
    queryFn: () => apiGet(`/api/ai/checks/${id}`, checkDetail),
  });
