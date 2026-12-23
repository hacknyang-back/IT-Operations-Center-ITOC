import { createHash, createHmac, randomBytes } from 'node:crypto';

// 헷갈리는 글자(I·L·O·U)를 뺀 32자. 12자면 60비트라 추측할 수 없다.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 12;

const encode = (bytes: Buffer) =>
  Array.from({ length: LENGTH }, (_, i) => ALPHABET[(bytes[i] ?? 0) % 32])
    .join('')
    .replaceAll(/(.{4})(?=.)/g, '$1-');

export const newAccessCode = () => encode(randomBytes(LENGTH));

/**
 * 같은 접수를 다시 보내면 같은 코드가 나와야 원본을 저장하지 않고도 다시 알려줄 수 있다.
 * retryKey는 접수를 보내는 순간 브라우저가 만들어, 접수한 화면만 다시 받을 수 있다.
 */
export const accessCodeFor = (submissionId: string, retryKey: string, secret: string) =>
  encode(createHmac('sha256', secret).update(`access-code:${submissionId}:${retryKey}`).digest());

/** 띄어쓰기·하이픈·대소문자와 헷갈리기 쉬운 글자는 구분하지 않는다. */
const normalize = (code: string) =>
  code.toUpperCase().replaceAll(/[\s-]/g, '').replaceAll('O', '0').replaceAll(/[IL]/g, '1');

export const hashAccessCode = (code: string) =>
  createHash('sha256').update(normalize(code)).digest('hex');
