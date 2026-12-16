import { LOCALES, type Preferences, THEMES } from '@itoc/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import i18n from '@/i18n';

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
  document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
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

export function usePreferences() {
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return useSyncExternalStore(subscribe, () => current);
}

systemDark.addEventListener('change', paint);
paint();
