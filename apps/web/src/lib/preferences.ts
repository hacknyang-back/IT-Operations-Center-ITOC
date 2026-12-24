import { LOCALES, type Preferences, THEMES } from '@itoc/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import i18n from '@/i18n';
import {
  getDesign,
  initLook,
  setTheme,
} from '../../../../packages/hacknyang-shared-foundation/dist/hn-foundation.esm.js';

const KEY = 'itoc.preferences'; // public/theme-init.js도 읽는다.
const stored = z.object({
  locale: z.enum(LOCALES).catch('ko'),
  theme: z.enum(THEMES).catch('system'),
});
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function read(): Preferences {
  try {
    return stored.parse(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
  } catch {
    return { locale: 'ko', theme: 'system' };
  }
}

let current = read();

export const isDark = () =>
  current.theme === 'dark' || (current.theme === 'system' && systemDark.matches);

function paint() {
  setTheme(isDark() ? 'dark' : 'light');
  document.documentElement.lang = current.locale;
  void i18n.changeLanguage(current.locale);
  for (const listener of listeners) listener();
}

export function applyPreferences({ locale, theme }: Partial<Preferences>) {
  current = { locale: locale ?? current.locale, theme: theme ?? current.theme };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // 저장할 수 없는 브라우저에서도 현재 화면에는 적용된다.
  }
  paint();
}

/** 반대 테마로 바꾼다. 시스템 설정과 같아지면 다시 시스템 설정을 따른다. */
export const toggledTheme = (): Preferences['theme'] =>
  isDark() === systemDark.matches ? (isDark() ? 'light' : 'dark') : 'system';

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const usePreferences = () => useSyncExternalStore(subscribe, () => current);

/** 디자인(Ember·클래식·아레나·한 화면)은 계정이 아니라 이 브라우저에만 저장한다. */
export const useDesign = () => useSyncExternalStore(subscribe, getDesign);

systemDark.addEventListener('change', paint);
// 다른 탭에서 바꾼 언어·테마를 예전 값으로 덮어쓰지 않도록 따라간다.
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  current = read();
  paint();
});
// 화면 모드는 공통 디자인이 적용하고, 바뀔 때마다 알린다.
for (const type of ['hn:theme', 'hn:design'])
  window.addEventListener(type, () => {
    for (const listener of listeners) listener();
  });
initLook({ prefix: 'itoc', skins: '/hn/skins/{}.css' }); // index.html의 hn-boot.js와 같은 값
paint();
