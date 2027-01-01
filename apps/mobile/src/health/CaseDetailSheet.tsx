/**
 * Case detail (T4): the web case overview (header facts, result so far, timeline) as a sheet over
 * `GET /health/cases/{id}`, with the case actions (T4-S2) each in its own sheet.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { NetworkError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { InfoLine } from '../purchasing/PurchasingSheetFrame.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { CloseCaseSheet } from './CloseCaseSheet.tsx';
import { HealthUpdateSheet } from './HealthUpdateSheet.tsx';
import { LogTreatmentSheet } from './LogTreatmentSheet.tsx';
import {
  CONDITION_KEYS,
  PRIORITY_KEYS,
  PRIORITY_TONES,
  STATUS_KEYS,
  STATUS_TONES_BY_CASE,
  SYMPTOMS,
  cowName,
  dayOfIllness,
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

export interface CaseDetailSheetProps {
  caseId: string | null;
  onClose: () => void;
  /** A write reached the server (or may have): the list behind is stale. */
  onChanged?: () => void;
  /** Show a success message on the page. */
  onNotice?: (message: string) => void;
}

export function CaseDetailSheet({ caseId, onClose, onChanged, onNotice }: CaseDetailSheetProps) {
  const { client, permissions } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const [state, setState] = useState<{ phase: 'loading' } | { phase: 'error'; offline: boolean } | { phase: 'ready'; detail: CaseDetail }>({
    phase: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  const [action, setAction] = useState<'treat' | 'update' | 'close' | null>(null);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // A reload after a write keeps the old detail on screen (and the action sheet over it) until the new one arrives.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (!caseId) {
      shown.current = null;
      setAction(null);
      return;
    }
    let active = true;
    const reload = shown.current === caseId;
    if (!reload) setState({ phase: 'loading' });
    client
      .get<unknown>(`/health/cases/${encodeURIComponent(caseId)}`)
      .then((res) => {
        if (!active) return;
        shown.current = caseId;
        setState({ phase: 'ready', detail: parseCaseDetail(res.data) });
      })
      .catch((error: unknown) => {
        if (active && !reload) setState({ phase: 'error', offline: error instanceof NetworkError });
      });
    return () => {
      active = false;
    };
  }, [caseId, client, attempt]);

  const detail = state.phase === 'ready' && state.detail.id === caseId ? state.detail : null;
  const open = detail !== null && detail.status !== 'RECOVERED' && detail.status !== 'MORTALITY' && detail.status !== 'CLOSED';
  const canTreat = can(permissions, 'healthcare.log-treatment');
  const canClose = can(permissions, 'healthcare.close-case');
  const changed = () => {
    retry();
    onChanged?.();
  };
  const saved = (message: string) => {
    setAction(null);
    onNotice?.(message);
  };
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
    <>
      <HealthSheetFrame
        visible={caseId !== null}
        title={detail ? cowName(detail.cow) : t('health.detail.title')}
        subtitle={detail ? [detail.cow.tagNumber, detail.caseCode].filter(Boolean).join(' · ') : undefined}
        onClose={onClose}
        testID="health-detail"
        footer={
          detail && open && (canTreat || canClose) ? (
            // Pinned, so the actions never sit between the facts and the history.
            <View style={{ gap: tokens.spacing.sm }}>
              {canTreat ? <Button label={t('health.treat.title')} size="md" onPress={() => setAction('treat')} testID="health-action-treat" /> : null}
              <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                {canTreat ? (
                  <View style={{ flex: 1, flexDirection: 'row' }}>
                    <Button label={t('health.update.title')} variant="secondary" size="md" grow onPress={() => setAction('update')} testID="health-action-update" />
                  </View>
                ) : null}
                {canClose ? (
                  <View style={{ flex: 1, flexDirection: 'row' }}>
                    <Button label={t('health.close.title')} variant="secondary" size="md" grow onPress={() => setAction('close')} testID="health-action-close" />
                  </View>
                ) : null}
              </View>
            </View>
          ) : undefined
        }
      >
        {state.phase === 'loading' || (state.phase === 'ready' && !detail) ? <SkeletonList rows={4} /> : null}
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
              {detail.condition ? <InfoLine label={t('health.field.condition')} value={t(CONDITION_KEYS[detail.condition])} strong /> : null}
              {detail.shedName ? <InfoLine label={t('health.detail.shed')} value={detail.shedName} /> : null}
              {/* The result box below carries days and plan; say them here when the server sent none. */}
              {detail.summary ? null : (
                <>
                  <InfoLine label={t('health.detail.daysSick')} value={format.numberSafe(dayOfIllness(detail.startDate, Date.now()))} />
                  {detail.planName ? (
                    <InfoLine
                      label={t('health.detail.protocol')}
                      value={`${detail.planName} · ${t('health.card.steps', { done: format.numberSafe(detail.currentStep), total: format.numberSafe(detail.totalSteps) })}`}
                    />
                  ) : null}
                </>
              )}
              {detail.note ? <InfoLine label={t('health.field.note')} value={detail.note} /> : null}
              {detail.symptoms.length ? (
                <InfoLine label={t('health.field.symptoms')} value={detail.symptoms.map(symptomLabel).join(', ')} />
              ) : null}
              {detail.lastDoseAt ? <InfoLine label={t('health.detail.lastDose')} value={date(detail.lastDoseAt)} /> : null}
              {detail.nextDoseAt ? <InfoLine label={t('health.detail.nextDose')} value={date(detail.nextDoseAt)} /> : null}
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
                {detail.planName ? <InfoLine label={t('health.detail.protocol')} value={detail.planName} /> : null}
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
      </HealthSheetFrame>
      {detail ? (
        <>
          <LogTreatmentSheet visible={action === 'treat'} caseId={detail.id} onClose={() => setAction(null)} onChanged={changed} onSaved={saved} />
          <HealthUpdateSheet
            visible={action === 'update'}
            caseId={detail.id}
            symptoms={detail.symptoms}
            onClose={() => setAction(null)}
            onChanged={changed}
            onSaved={saved}
          />
          <CloseCaseSheet
            visible={action === 'close'}
            detail={detail}
            onClose={() => setAction(null)}
            onChanged={changed}
            onClosed={(message) => {
              saved(message);
              onClose();
            }}
          />
        </>
      ) : null}
    </>
  );
}
