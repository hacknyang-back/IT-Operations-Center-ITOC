import { LOCALES, type Preferences } from '@itoc/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiSend, errorText } from '@/lib/api';
import { applyPreferences, isDark, toggledTheme, usePreferences } from '@/lib/preferences';
import { sessionQuery } from '@/lib/session';

const LOCALE_NAMES = { ko: '한국어', en: 'English' } as const;

/** 로그인 전에는 브라우저에만, 로그인 후에는 계정에도 저장한다. */
export function PreferenceControls() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const preferences = usePreferences();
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
  );
}
