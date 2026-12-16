import i18n from '@/i18n';

const SEOUL = 'Asia/Seoul';
const KST = 9 * 3_600_000; // 한국은 서머타임이 없다.
const tag = () => (i18n.language === 'en' ? 'en-GB' : 'ko-KR');

export const formatDateTime = (date: Date) =>
  new Intl.DateTimeFormat(tag(), {
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
    timeZone: SEOUL,
  }).format(date);

/** 표처럼 좁은 곳: 올해면 연도를 뺀다. */
export function formatShort(date: Date) {
  const sameYear = toSeoulInput(date).slice(0, 4) === toSeoulInput(new Date()).slice(0, 4);
  return new Intl.DateTimeFormat(tag(), {
    ...(!sameYear && { year: '2-digit' }),
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: SEOUL,
  }).format(date);
}

export const formatMinutes = (minutes: number) =>
  minutes < 60
    ? i18n.t('minutes', { m: minutes })
    : i18n.t('hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 });

export const formatBytes = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** <input type="datetime-local"> 값. PC의 시간대와 상관없이 서울 시각으로 다룬다. */
export const toSeoulInput = (date: Date) =>
  new Date(date.getTime() + KST).toISOString().slice(0, 16);
export const fromSeoulInput = (value: string) => new Date(`${value}:00+09:00`);
