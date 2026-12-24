/**
 * The Protocols view of the Reproduction page: "Cows on protocol" (by status) and the templates to apply. Creating and
 * editing templates stays on the web for now.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge, type StatusBadgeProps } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { INSTANCE_TABS, STATUS_KEY, type Instance, type InstanceStatus, type InstanceTab } from './protocol-model.ts';
import { ApplySheet, InstanceSheet, OUTCOME_LABEL } from './ProtocolSheets.tsx';
import { useProtocols } from './useProtocols.ts';

const TONE: Record<InstanceStatus, StatusBadgeProps['tone']> = {
  DRAFT: 'neutral',
  SCHEDULED: 'neutral',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  FAILED: 'destructive',
};

export function ProtocolsView({ refreshKey }: { refreshKey: number }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { permissions } = useAuth();

  const [tab, setTab] = useState<InstanceTab>('active');
  const [open, setOpen] = useState<Instance | null>(null);
  const [applying, setApplying] = useState<{ protocolId: string | null } | null>(null);
  const data = useProtocols(true, tab);
  const canApply = can(permissions, 'reproduction.create');

  // Pull to refresh on the page (the key changes) refetches this view too.
  const reload = useRef(data.reload);
  reload.current = data.reload;
  const seenKey = useRef(refreshKey);
  useEffect(() => {
    if (seenKey.current === refreshKey) return;
    seenKey.current = refreshKey;
    void reload.current();
  }, [refreshKey]);

  // Coming back to the screen refetches silently; the first focus is the initial load.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) void reload.current();
      focused.current = true;
    }, []),
  );

  const card = {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: tokens.radius.md,
    backgroundColor: colors.card,
    padding: tokens.spacing.sm,
    gap: tokens.spacing.xs,
  } as const;

  const nameOf = (i: Instance) => data.names[i.cattleId] ?? t('repro.proto.animal');
  const heading = (key: MessageKey) => (
    <Text role="body" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
      {t(key)}
    </Text>
  );

  let body;
  if (data.status === 'loading') body = <SkeletonList rows={4} />;
  else if (data.status === 'error') body = <ErrorState kind="network" onRetry={data.retry} testID="proto-error" />;
  else {
    body = (
      <>
        {data.instances.length === 0 ? <EmptyState testID="proto-empty" title={t('repro.proto.empty')} /> : null}
        {data.instances.map((i) => {
          const status = t(`repro.proto.status.${STATUS_KEY[i.status] ?? 'draft'}`);
          const outcome = OUTCOME_LABEL[i.outcome as keyof typeof OUTCOME_LABEL];
          const facts = [
            t('repro.proto.startedOn', { date: format.dateSafe(new Date(i.startDate)) }),
            outcome ? t(outcome) : i.aiDoneAt ? t('repro.proto.waitingCheck') : '',
          ].filter(Boolean);
          return (
            <PressableSurface
              key={i.id}
              onPress={() => setOpen(i)}
              accessibilityRole="button"
              pressedStyle="overlay"
              accessibilityLabel={[nameOf(i), i.protocolName, status, ...facts].join(', ')}
              testID={`proto-instance-${i.id}`}
              style={card}
            >
              <Text role="body" color="foreground" style={{ fontWeight: '600' }}>
                {nameOf(i)}
              </Text>
              <StatusBadge tone={TONE[i.status] ?? 'neutral'} label={status} />
              <Text role="caption" color="mutedForeground">
                {[i.protocolName, ...facts].join(' · ')}
              </Text>
            </PressableSurface>
          );
        })}

        {heading('repro.proto.library')}
        {data.protocols.map((p) => (
          <View key={p.id} style={card}>
            <Text role="body" color="foreground" style={{ fontWeight: '600' }}>
              {p.name}
            </Text>
            <Text role="caption" color="mutedForeground">
              {[
                t('repro.proto.length', { days: format.numberSafe(p.durationDays), steps: format.numberSafe(p.stepCount) }),
                t('repro.proto.runningCount', { count: format.numberSafe(p.running) }),
                p.conceptionRate === null ? '' : t('repro.proto.conception', { rate: format.numberSafe(p.conceptionRate) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            {p.description ? (
              <Text role="caption" color="mutedForeground">
                {p.description}
              </Text>
            ) : null}
            {canApply ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Button
                  label={t('repro.proto.apply')}
                  accessibilityLabel={`${t('repro.proto.apply')}, ${p.name}`}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  onPress={() => setApplying({ protocolId: p.id })}
                  testID={`proto-library-apply-${p.id}`}
                />
              </View>
            ) : null}
          </View>
        ))}
      </>
    );
  }

  return (
    <View style={{ gap: tokens.spacing.xs + 2 }} testID="proto-view">
      <FilterChips
        options={INSTANCE_TABS.map((key) => ({ key, label: t(key === 'active' ? 'repro.proto.tab.active' : `repro.proto.tab.${STATUS_KEY[key]}`), testID: `proto-tab-${key}` }))}
        selected={tab}
        onSelect={setTab}
        accessibilityLabel={t('repro.filter.label')}
      />
      {body}
      {open ? <InstanceSheet instance={open} animal={nameOf(open)} onClose={() => setOpen(null)} onChanged={() => void data.reload()} /> : null}
      {applying ? (
        <ApplySheet
          protocols={data.protocols}
          initialId={applying.protocolId}
          onClose={() => setApplying(null)}
          onApplied={() => void data.reload()}
        />
      ) : null}
    </View>
  );
}
