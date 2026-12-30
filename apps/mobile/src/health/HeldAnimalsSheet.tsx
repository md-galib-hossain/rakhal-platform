/** The animals whose milk or meat must not be sold (`GET /health/withholding`). Read only. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { cowName, parseHeldPage, type HeldAnimal } from './health-model.ts';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';

export function HeldAnimalsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const [items, setItems] = useState<HeldAnimal[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState<'network' | 'generic' | null>(null);
  const seq = useRef(0);

  const load = useCallback(
    async (cursor: string | null) => {
      const run = (seq.current += 1);
      setFailed(null);
      try {
        const res = await client.get<unknown>('/health/withholding', { query: { limit: 50, ...(cursor ? { cursor } : {}) } });
        if (run !== seq.current) return;
        const page = parseHeldPage(res.data, res.meta);
        setItems((prev) => (cursor && prev ? [...prev, ...page.items] : page.items));
        setNext(page.nextCursor);
      } catch (error) {
        if (run === seq.current) setFailed(error instanceof NetworkError ? 'network' : 'generic');
      }
    },
    [client],
  );

  useEffect(() => {
    if (!visible) return;
    setItems(null);
    setNext(null);
    void load(null);
  }, [visible, load]);

  const date = (iso: string) => format.dateSafe(Date.parse(iso));

  return (
    <HealthSheetFrame visible={visible} title={t('health.held.title')} onClose={onClose} testID="health-held">
      {failed && !items ? (
        <ErrorState kind={failed} onRetry={() => void load(null)} testID="health-held-error" />
      ) : !items ? (
        <ActivityIndicator color={colors.primary} testID="health-held-loading" />
      ) : items.length === 0 ? (
        <EmptyState title={t('health.held.empty')} testID="health-held-empty" />
      ) : (
        <>
          {items.map((item) => (
            <Card key={item.cow.id}>
              <View accessible style={{ gap: tokens.spacing.xs }} testID={`health-held-${item.cow.id}`}>
                <Text role="label" weight="semibold">
                  {[cowName(item.cow), item.cow.name ? item.cow.tagNumber : null].filter(Boolean).join(' · ')}
                </Text>
                {item.milkUntil ? <Text role="caption">{t('health.held.milkUntil', { date: date(item.milkUntil) })}</Text> : null}
                {item.meatUntil ? <Text role="caption">{t('health.held.meatUntil', { date: date(item.meatUntil) })}</Text> : null}
                {item.releasable ? (
                  <Text role="caption" color="warningText">
                    {t('health.held.releasable')}
                  </Text>
                ) : null}
              </View>
            </Card>
          ))}
          {next ? <Button label={t(failed ? 'common.retry' : 'health.held.more')} variant="secondary" onPress={() => void load(next)} testID="health-held-more" /> : null}
        </>
      )}
    </HealthSheetFrame>
  );
}
