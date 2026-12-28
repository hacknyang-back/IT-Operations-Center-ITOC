import {
  aiContext,
  type AiPlatform,
  type BlockListQuery,
  blockRow,
  checkCode,
  checkCodeIssued,
  checkDetail,
  type CheckListQuery,
  checkProgress,
  checkRow,
  deviceRow,
  listOf,
  pcList,
  type PcListQuery,
  skillList,
  type SkillListQuery,
} from '@itoc/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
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

export const GUARDS = {
  WINDOWS: 'itoc-guard.ps1',
  LINUX: 'itoc-guard.py',
} as const satisfies Record<AiPlatform, string>;

async function fetchProgram(url: string, mark: string) {
  const res = await fetch(url);
  const text = await res.text();
  // 없는 파일이면 nginx가 화면(index.html)을 준다.
  if (!res.ok || !text.includes(mark)) throw new Error('프로그램을 받지 못했다.');
  return text;
}

function saveProgram(platform: AiPlatform, file: string, text: string) {
  const { prefix, newline } = PROGRAMS[platform];
  // PowerShell 5.1은 BOM이 없으면 한글을 깨뜨린다.
  const url = URL.createObjectURL(
    new Blob([prefix + text.replaceAll(/\r?\n/g, newline)], { type: 'application/octet-stream' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** 문지기에 ITOC 주소를 넣어 저장한다. 토큰은 파일에 넣지 않는다. */
export async function downloadGuard(platform: AiPlatform) {
  const file = GUARDS[platform];
  const text = await fetchProgram(`/ai-guard/${file}`, '__ITOC_SERVER__');
  saveProgram(platform, file, text.replace('__ITOC_SERVER__', new URL(location.href).origin));
}

/** 1회용 코드를 받아 점검 프로그램에 넣고 파일로 저장한다. 프로그램 자체는 모두에게 똑같다. */
export async function downloadCheck(platform: AiPlatform) {
  const { file } = PROGRAMS[platform];
  const text = await fetchProgram(`/ai-check/${file}`, '__ITOC_CODE__');
  const issued = await apiSend('POST', '/api/intake/ai/check-codes', { platform }, checkCodeIssued);
  // 두 값 모두 정해진 모양이라 프로그램의 따옴표를 벗어날 수 없다.
  saveProgram(
    platform,
    file,
    text
      .replace('__ITOC_SERVER__', new URL(location.href).origin)
      .replace('__ITOC_CODE__', checkCode.parse(issued.code)),
  );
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
export const skillsQuery = (search: SkillListQuery) =>
  queryOptions({
    queryKey: ['ai', 'skills', search],
    queryFn: () => apiGet(`/api/ai/skills?${toQuery(search)}`, skillList),
    placeholderData: keepPreviousData,
    refetchInterval: pollEvery(60_000),
  });
export const blocksQuery = (search: BlockListQuery) =>
  queryOptions({
    queryKey: ['ai', 'blocks', search],
    queryFn: () => apiGet(`/api/ai/blocks?${toQuery(search)}`, listOf(blockRow)),
    placeholderData: keepPreviousData,
    refetchInterval: pollEvery(60_000),
  });
export const devicesQuery = queryOptions({
  queryKey: ['ai', 'devices'],
  queryFn: () => apiGet('/api/ai/devices', z.array(deviceRow)),
  refetchInterval: pollEvery(60_000),
});
