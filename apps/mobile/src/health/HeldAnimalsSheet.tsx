/** The animals whose milk or meat must not be sold (`GET /health/withholding`), with release once every date has passed. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useOffline, useWriteError } from './action-common.tsx';
import { appendNew, cowName, parseHeldPage, type HeldAnimal } from './health-model.ts';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';

export interface HeldAnimalsSheetProps {
  visible: boolean;
  onClose: () => void;
  onChanged: () => void;
  onNotice: (message: string) => void;
}

export function HeldAnimalsSheet({ visible, onClose, onChanged, onNotice }: HeldAnimalsSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { client, permissions } = useAuth();
  const offline = useOffline();
  const writeError = useWriteError();
  const [items, setItems] = useState<HeldAnimal[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState<'network' | 'generic' | null>(null);
  const [releasing, setReleasing] = useState<HeldAnimal | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const working = useRef(false);
  const canRelease = can(permissions, 'healthcare.update');

  const load = useCallback(
    async (cursor: string | null) => {
      const run = (seq.current += 1);
      setFailed(null);
      try {
        const res = await client.get<unknown>('/health/withholding', { query: { limit: 50, ...(cursor ? { cursor } : {}) } });
        if (run !== seq.current) return;
        const page = parseHeldPage(res.data, res.meta);
        setItems((prev) => (cursor && prev ? appendNew(prev, page.items, (row) => row.cow.id) : page.items));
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
    setReleasing(null);
    setError(null);
    void load(null);
  }, [visible, load]);

  const release = async (animal: HeldAnimal) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      for (const id of animal.withdrawalIds) await client.post(`/health/safety-withdrawals/${encodeURIComponent(id)}/release`, {});
      onNotice(t('health.held.released', { name: cowName(animal.cow) }));
    } catch (e) {
      setError(writeError(e));
    } finally {
      working.current = false;
      setBusy(false);
      setReleasing(null);
      // Also after a failure: some of the holds may have been released.
      void load(null);
      onChanged();
    }
  };

  const date = (iso: string) => format.dateSafe(Date.parse(iso));

  return (
    <>
    <HealthSheetFrame
      visible={visible}
      title={t('health.held.title')}
      onClose={onClose}
      busy={busy}
      error={error}
      notice={offline ? t('health.action.offline') : null}
      testID="health-held"
    >
      {failed && !items ? (
        <ErrorState kind={failed} onRetry={() => void load(null)} testID="health-held-error" />
      ) : !items ? (
        <View testID="health-held-loading">
          <SkeletonList rows={4} />
        </View>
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
                    {t(canRelease ? 'health.held.releasable' : 'health.held.releasableAsk')}
                  </Text>
                ) : null}
              </View>
              {item.releasable && canRelease ? (
                <Button
                  label={t('health.held.release')}
                  variant="secondary"
                  disabled={busy || offline}
                  onPress={() => setReleasing(item)}
                  testID={`health-held-release-${item.cow.id}`}
                />
              ) : null}
            </Card>
          ))}
          {next ? <Button label={t(failed ? 'common.retry' : 'health.held.more')} variant="secondary" onPress={() => void load(next)} testID="health-held-more" /> : null}
        </>
      )}
    </HealthSheetFrame>
    <ConfirmSheet
      visible={releasing !== null}
      title={t('health.held.releaseTitle', { name: releasing ? cowName(releasing.cow) : '' })}
      message={t('health.held.releaseMessage')}
      confirmLabel={t('health.held.release')}
      loading={busy}
      onConfirm={() => releasing && void release(releasing)}
      onCancel={() => setReleasing(null)}
    />
    </>
  );
}
