import { LOCALES, type Preferences } from '@itoc/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiSend, errorText } from '@/lib/api';
import {
  applyPreferences,
  isDark,
  toggledTheme,
  useDesign,
  usePreferences,
} from '@/lib/preferences';
import { sessionQuery } from '@/lib/session';
import {
  type Design,
  getDesigns,
  getTheme,
  L,
  setDesign,
} from '../../../../packages/hacknyang-shared-foundation/dist/hn-foundation.esm.js';

const LOCALE_NAMES = { ko: '한국어', en: 'English' } as const;

/** 언어와 테마는 로그인 전에는 브라우저에만, 로그인 후에는 계정에도 저장한다. */
export function PreferenceControls({
  look = true,
}: {
  /** 공통 틀에는 화면 모드 버튼이 이미 있다. */
  look?: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const preferences = usePreferences();
  const design = useDesign();
  const save = useMutation({
    mutationFn: async (next: Partial<Preferences>) => {
      const session = queryClient.getQueryData(sessionQuery.queryKey);
      if (!session) return;
      await apiSend('PATCH', '/api/auth/me', next);
      queryClient.setQueryData(sessionQuery.queryKey, {
        ...session,
        user: { ...session.user, ...next },
      });
    },
    onMutate: (next) => {
      const previous = preferences;
      applyPreferences(next);
      return previous;
    },
    onError: (_err, _next, previous) => previous && applyPreferences(previous),
  });
  // 공통 틀의 밝기 버튼으로 바꾼 값도 계정에 저장한다.
  const { mutate } = save;
  useEffect(() => {
    const onTheme = () => {
      if ((getTheme() === 'dark') !== isDark()) mutate({ theme: toggledTheme() });
    };
    window.addEventListener('hn:theme', onTheme);
    return () => window.removeEventListener('hn:theme', onTheme);
  }, [mutate]);
  const [designError, setDesignError] = useState('');
  // 아레나와 한 화면은 파일을 받은 뒤에 바뀐다. 받지 못하면 쓰던 디자인이 그대로 남는다.
  const chooseDesign = async (next: Design) =>
    setDesignError((await setDesign(next)) ? '' : L('lookFailed'));
  const themeLabel = isDark() ? t('theme.toLight') : t('theme.toDark');

  return (
    <>
      {save.error && (
        <span role="alert" className="text-xs text-err">
          {errorText(save.error)}
        </span>
      )}
      <fieldset className="hn-seg" aria-label={t('language')}>
        {LOCALES.map((locale) => (
          <button
            key={locale}
            type="button"
            lang={locale}
            translate="no"
            aria-pressed={preferences.locale === locale}
            onClick={() => save.mutate({ locale })}
          >
            {LOCALE_NAMES[locale]}
          </button>
        ))}
      </fieldset>
      {look && (
        <>
          {designError && (
            <span role="alert" className="text-xs text-err">
              {designError}
            </span>
          )}
          <fieldset className="hn-seg" aria-label={t('design.label')}>
            {getDesigns().map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={design === d}
                onClick={() => void chooseDesign(d)}
              >
                {t(`design.${d}`)}
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            className="hn-btn ghost icon"
            title={themeLabel}
            aria-label={themeLabel}
            onClick={() => save.mutate({ theme: toggledTheme() })}
          >
            {isDark() ? <Sun className="hn-i" /> : <Moon className="hn-i" />}
          </button>
        </>
      )}
    </>
  );
}
