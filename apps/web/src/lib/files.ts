import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '@itoc/shared';
import { ApiError, apiSend, errorText } from './api';

export const ACCEPT = Object.keys(ATTACHMENT_TYPES)
  .map((ext) => `.${ext}`)
  .join(',');

/** 한 개가 실패해도 나머지는 올리고, 실패한 파일과 이유를 돌려준다. */
export async function uploadFiles(url: string, files: readonly File[]) {
  const failed: { file: File; name: string; reason: string; error: unknown }[] = [];
  for (const file of files) {
    try {
      if (file.size > MAX_ATTACHMENT_BYTES) throw new ApiError('FILE_TOO_LARGE');
      const body = new FormData();
      body.append('file', file);
      await apiSend('POST', url, body);
    } catch (err) {
      failed.push({ file, name: file.name, reason: errorText(err), error: err });
    }
  }
  return failed;
}
export type FailedFile = Awaited<ReturnType<typeof uploadFiles>>[number];
