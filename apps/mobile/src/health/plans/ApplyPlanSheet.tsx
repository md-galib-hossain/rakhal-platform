/**
 * Apply a plan to animals (`POST /health/plans/:id/apply`): pick animals (the shared picker has shed, group and status
 * filters and select all), a start date, then check the dated steps and the stock before confirming. Online only.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider.tsx';
import { todayIso } from '../../cattle/cattle-detail-model.ts';
import { Button } from '../../components/actions/Button.tsx';
import { DatePickerSheet } from '../../components/picker/DatePickerSheet.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../../events/AnimalPickerModal.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { PurchasingSheetFrame } from '../../purchasing/PurchasingSheetFrame.tsx';
import { useOffline, useWriteError } from '../action-common.tsx';
import { parseApplyResult, parseShortfalls, stepDate, type HealthPlan, type Shortfall } from './plans-model.ts';

export function ApplyPlanSheet({ plan, onClose, onApplied }: { plan: HealthPlan; onClose: () => void; onApplied: (message: string) => void }) {
  const { client } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const offline = useOffline();
  const writeError = useWriteError();

  const [cows, setCows] = useState<string[]>([]);
  const [start, setStart] = useState(() => todayIso());
  const [picking, setPicking] = useState<'cows' | 'date' | null>(null);
  const [stock, setStock] = useState<Shortfall[] | 'checking' | 'failed'>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const applying = useRef(false);

  useEffect(() => {
    if (cows.length === 0) {
      setStock([]);
      return;
    }
    let active = true;
    setStock('checking');
    client
      .get<unknown>(`/health/plans/${encodeURIComponent(plan.id)}/stock-check`, { query: { animals: cows.length } })
      .then((res) => {
        if (active) setStock(parseShortfalls(res.data));
      })
      .catch(() => {
        // The apply itself still refuses when stock is short.
        if (active) setStock('failed');
      });
    return () => {
      active = false;
    };
  }, [client, plan.id, cows.length]);

  const shortfalls = Array.isArray(stock) ? stock : [];

  const apply = async () => {
    if (applying.current) return;
    applying.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await client.post<unknown>(`/health/plans/${encodeURIComponent(plan.id)}/apply`, { cattleIds: cows, startDate: start });
      const { applied, skipped } = parseApplyResult(res.data);
      onApplied(
        skipped > 0
          ? t('healthPlans.apply.doneSkipped', { applied: format.numberSafe(applied), skipped: format.numberSafe(skipped) })
          : t('healthPlans.apply.done', { applied: format.numberSafe(applied) }),
      );
    } catch (e) {
      setError(writeError(e));
      applying.current = false;
      setBusy(false);
    }
  };

  const amount = (n: number) => format.numberSafe(n, { fractionDigits: 2 });

  return (
    <>
      <PurchasingSheetFrame
        visible={picking === null}
        title={t('healthPlans.apply.title')}
        subtitle={plan.name}
        onClose={onClose}
        busy={busy}
        error={error}
        notice={offline ? t('health.action.offline') : null}
        actions={[
          {
            label: t('healthPlans.apply.confirm'),
            onPress: () => void apply(),
            loading: busy,
            disabled: offline || cows.length === 0 || shortfalls.length > 0 || stock === 'checking',
            testID: 'plan-apply-save',
          },
        ]}
        testID="plan-apply-sheet"
      >
        <Button
          label={cows.length > 0 ? t('healthPlans.apply.chosen', { count: format.numberSafe(cows.length) }) : t('healthPlans.apply.choose')}
          variant="secondary"
          onPress={() => setPicking('cows')}
          testID="plan-apply-cows"
        />
        <Button
          label={t('healthPlans.apply.start', { date: format.dateSafe(stepDate(start, 1)) })}
          variant="secondary"
          onPress={() => setPicking('date')}
          testID="plan-apply-date"
        />
        {shortfalls.length > 0 ? (
          <View
            style={{ gap: tokens.spacing.xs, padding: tokens.spacing.md, borderWidth: 1, borderRadius: tokens.radius.md, borderColor: colors.destructive }}
            testID="plan-apply-short"
          >
            <Text role="label" color="destructiveText" weight="semibold" accessibilityLiveRegion="polite">
              {t('healthPlans.apply.shortTitle')}
            </Text>
            {shortfalls.map((s) => (
              <Text key={s.name} role="caption" color="destructiveText">
                {t('healthPlans.apply.shortLine', { name: s.name, needed: `${amount(s.needed)} ${s.unit}`.trim(), available: `${amount(s.available)} ${s.unit}`.trim() })}
              </Text>
            ))}
          </View>
        ) : null}
        {stock === 'failed' ? (
          <Text role="caption" color="mutedForeground">
            {t('healthPlans.apply.stockUnknown')}
          </Text>
        ) : null}
        <Text role="label" weight="semibold" accessibilityRole="header">
          {t('healthPlans.apply.schedule')}
        </Text>
        {plan.steps.map((step, index) => (
          <Text key={index} role="caption" color="mutedForeground">
            {[
              format.dateSafe(stepDate(start, step.dayNumber)),
              step.timeOfDay ?? '',
              step.medicineName ?? step.title,
              step.doseAmount === null ? '' : `${amount(step.doseAmount)} ${step.doseUnit ?? ''}`.trim(),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        ))}
      </PurchasingSheetFrame>
      <AnimalPickerModal
        visible={picking === 'cows'}
        mode="multi"
        onClose={() => setPicking(null)}
        onConfirm={(selected) => {
          setCows(selected.map((c) => c.id));
          setPicking(null);
        }}
      />
      <DatePickerSheet
        visible={picking === 'date'}
        mode="single"
        value={start}
        onClose={() => setPicking(null)}
        onConfirmSingle={(date) => {
          if (date) setStart(date);
          setPicking(null);
        }}
      />
    </>
  );
}
