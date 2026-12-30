/** "Herd health": the two figures nobody needs every time, behind the info button. */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { InfoLine } from '../purchasing/PurchasingSheetFrame.tsx';
import { parseHerdHealth, type HerdHealth } from './health-model.ts';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';

export function HerdHealthSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors } = useTheme();
  const { client } = useAuth();
  const [data, setData] = useState<HerdHealth | null>(null);
  const [failed, setFailed] = useState<'network' | 'generic' | null>(null);

  const load = useCallback(() => {
    setFailed(null);
    void client
      .get<unknown>('/health/dashboard')
      .then((res) => setData(parseHerdHealth(res.data)))
      .catch((error: unknown) => setFailed(error instanceof NetworkError ? 'network' : 'generic'));
  }, [client]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const count = (n: number) => format.numberSafe(Math.round(n));

  return (
    <HealthSheetFrame visible={visible} title={t('health.herd.open')} onClose={onClose} testID="health-herd-sheet">
      {failed ? (
        <ErrorState kind={failed} onRetry={load} testID="health-herd-error" />
      ) : !data ? (
        <ActivityIndicator color={colors.primary} testID="health-herd-loading" />
      ) : (
        <>
          <InfoLine label={t('health.kpi.healthy')} value={`${count(data.healthyPct)}% (${count(data.healthy)}/${count(data.total)})`} testID="health-herd-healthy" />
          <InfoLine label={t('health.kpi.medicine')} value={format.moneySafe(Math.round(data.medicineExpense))} testID="health-herd-medicine" />
        </>
      )}
    </HealthSheetFrame>
  );
}
