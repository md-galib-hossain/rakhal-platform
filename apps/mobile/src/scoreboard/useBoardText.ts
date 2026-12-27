/** `t` for texts with a number written in them ("out of 100", "7 days of records"): shown in the user's chosen digits. */
import { applyDigits } from '@rakhal/domain';
import { useMemo } from 'react';
import type { MessageKey } from '../i18n/messages.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';

export function useBoardText() {
  const locale = useLocale();
  const { t, digits } = locale;
  return useMemo(
    () => ({
      ...locale,
      t: (key: MessageKey, params?: Record<string, string | number>) => applyDigits(t(key, params), digits),
    }),
    [locale, t, digits],
  );
}
