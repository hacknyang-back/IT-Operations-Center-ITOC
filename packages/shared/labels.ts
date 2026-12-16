import en from './labels/en.json' with { type: 'json' };
import ko from './labels/ko.json' with { type: 'json' };
import type { Locale } from './enums.ts';

/** enum과 CSV·보고서 열 이름. 화면(i18n의 enums)과 서버가 만드는 파일이 같은 문구를 쓴다. */
export const LABELS: Record<Locale, typeof ko> = { ko, en };
