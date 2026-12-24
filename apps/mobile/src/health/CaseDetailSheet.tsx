/**
 * Case detail, read only (T4): the web case overview (header facts, result so far, timeline) as a sheet over
 * `GET /health/cases/{id}`. Treatments, updates and closing come in a later PR.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { InfoLine, PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import {
  CARE_TYPE_KEYS,
  CONDITION_KEYS,
  PRIORITY_KEYS,
  PRIORITY_TONES,
  STATUS_KEYS,
  STATUS_TONES_BY_CASE,
  SYMPTOMS,
  cowName,
  parseCaseDetail,
  type CaseDetail,
  type CaseEvent,
} from './health-model.ts';

const PROGRESS_KEYS: Record<string, MessageKey> = {
  IMPROVING: 'health.filter.improving',
  WORSENING: 'health.filter.worsening',
  STABLE: 'health.filter.stable',
};

const STEP_STATE_KEYS: Record<string, MessageKey> = {
  MISSED: 'health.timeline.stepMissed',
  SKIPPED: 'health.timeline.stepSkipped',
  RESCHEDULED: 'health.timeline.stepRescheduled',
  OVERDUE: 'health.timeline.stepOverdue',
};

export function CaseDetailSheet({ caseId, onClose }: { caseId: string | null; onClose: () => void }) {
  const { client } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const [state, setState] = useState<{ phase: 'loading' } | { phase: 'error'; offline: boolean } | { phase: 'ready'; detail: CaseDetail }>({
    phase: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!caseId) return;
    let active = true;
    setState({ phase: 'loading' });
    client
      .get<unknown>(`/health/cases/${encodeURIComponent(caseId)}`)
      .then((res) => {
        if (active) setState({ phase: 'ready', detail: parseCaseDetail(res.data) });
      })
      .catch((error: unknown) => {
        if (active) setState({ phase: 'error', offline: error instanceof NetworkError });
      });
    return () => {
      active = false;
    };
  }, [caseId, client, attempt]);

  const detail = state.phase === 'ready' ? state.detail : null;
  const date = (iso: string) => format.dateSafe(Date.parse(iso));
  const symptomLabel = (value: string) => {
    const preset = SYMPTOMS.find((s) => s.value === value);
    return preset ? t(preset.labelKey) : value;
  };

  const eventText = (event: CaseEvent): { title: string; detail: string } => {
    const join = (parts: (string | null)[]) => parts.filter(Boolean).join(' · ');
    switch (event.kind) {
      case 'opened':
        return { title: t('health.timeline.opened'), detail: join([t(PRIORITY_KEYS[event.priority]), event.actor]) };
      case 'update': {
        const key = PROGRESS_KEYS[event.progress];
        const temperature = event.temperature === null ? null : `${format.numberSafe(event.temperature, { fractionDigits: 1 })} °C`;
        return {
          title: t('health.timeline.update', { progress: key ? t(key) : event.progress }),
          detail: join([temperature, event.observation, event.actor]),
        };
      }
      case 'treatment':
        return {
          title: t('health.timeline.treatment', { medicine: event.medicine ?? '—' }),
          detail: join([event.dose, event.route, event.actor]),
        };
      case 'stepDone':
        return { title: t('health.timeline.stepDone', { title: event.title }), detail: '' };
      case 'step': {
        const key = STEP_STATE_KEYS[event.status];
        return { title: key ? t(key, { title: event.title }) : event.title, detail: '' };
      }
      case 'closed':
        return { title: t('health.timeline.closed', { status: t(STATUS_KEYS[event.status]) }), detail: event.reason ?? '' };
      case 'mortality':
        return { title: t('health.status.mortality'), detail: event.cause ?? '' };
    }
  };

  return (
    <PurchasingSheetFrame
      visible={caseId !== null}
      title={detail ? cowName(detail.cow) : t('health.detail.title')}
      subtitle={detail ? [detail.cow.tagNumber, detail.caseCode].filter(Boolean).join(' · ') : undefined}
      onClose={onClose}
      testID="health-detail"
    >
      {state.phase === 'loading' ? <SkeletonList rows={4} /> : null}
      {state.phase === 'error' ? (
        <ErrorState kind={state.offline ? 'network' : 'generic'} onRetry={retry} testID="health-detail-error" />
      ) : null}
      {detail ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
            <StatusBadge tone={PRIORITY_TONES[detail.priority]} label={t(PRIORITY_KEYS[detail.priority])} singleLine />
            <StatusBadge tone={STATUS_TONES_BY_CASE[detail.status]} label={t(STATUS_KEYS[detail.status])} singleLine />
          </View>
          {detail.withholding && detail.safeDate ? (
            <StatusBadge tone="warning" label={t('health.detail.safeFrom', { date: date(detail.safeDate) })} singleLine />
          ) : null}

          <View style={{ gap: tokens.spacing.sm }}>
            <InfoLine label={t('health.field.condition')} value={detail.condition ? t(CONDITION_KEYS[detail.condition]) : '—'} strong />
            <InfoLine label={t('health.field.careType')} value={t(CARE_TYPE_KEYS[detail.careType])} />
            <InfoLine label={t('health.detail.shed')} value={detail.shedName ?? '—'} />
            {detail.note ? <InfoLine label={t('health.field.note')} value={detail.note} /> : null}
            {detail.symptoms.length ? (
              <InfoLine label={t('health.field.symptoms')} value={detail.symptoms.map(symptomLabel).join(', ')} />
            ) : null}
            <InfoLine label={t('health.detail.lastDose')} value={detail.lastDoseAt ? date(detail.lastDoseAt) : '—'} />
            <InfoLine label={t('health.detail.nextDose')} value={detail.nextDoseAt ? date(detail.nextDoseAt) : '—'} />
          </View>

          {detail.summary ? (
            <View
              style={{
                gap: tokens.spacing.sm,
                padding: tokens.spacing.md,
                borderRadius: tokens.radius.lg,
                borderWidth: 1,
                borderColor: colors.border,
              }}
              testID="health-detail-summary"
            >
              <InfoLine label={t('health.detail.daysSick')} value={format.numberSafe(detail.summary.daysSick)} />
              <InfoLine label={t('health.detail.treatments')} value={format.numberSafe(detail.summary.treatmentCount)} />
              <InfoLine label={t('health.detail.protocol')} value={detail.planName ?? '—'} />
              {detail.summary.stepsTotal > 0 ? (
                <InfoLine
                  label={t('health.detail.stepsDone')}
                  value={`${format.numberSafe(detail.summary.stepsDone)}/${format.numberSafe(detail.summary.stepsTotal)}`}
                />
              ) : null}
              <InfoLine label={t('health.detail.cost')} value={format.moneySafe(detail.summary.totalCost)} />
            </View>
          ) : null}

          <Text role="title" weight="semibold" accessibilityRole="header">
            {t('health.detail.timeline')}
          </Text>
          <View style={{ gap: tokens.spacing.sm }}>
            {detail.events.map((event) => {
              const text = eventText(event);
              return (
                <View
                  key={event.id}
                  accessible
                  testID={`health-event-${event.kind}`}
                  style={{ gap: 2, paddingLeft: tokens.spacing.sm, borderLeftWidth: 2, borderLeftColor: colors.border }}
                >
                  <Text role="label" weight="semibold">
                    {text.title}
                  </Text>
                  {text.detail ? (
                    <Text role="caption" color="mutedForeground">
                      {text.detail}
                    </Text>
                  ) : null}
                  <Text role="caption" color="mutedForeground">
                    {format.dateTimeSafe(Date.parse(event.at))}
                  </Text>
                </View>
              );
            })}
          </View>
        </>
      ) : null}
    </PurchasingSheetFrame>
  );
}
