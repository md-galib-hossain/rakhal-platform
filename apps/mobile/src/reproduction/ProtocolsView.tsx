/**
 * The Protocols view of the Reproduction page: "Cows on protocol" (by status) and the templates: apply any, create,
 * edit and delete the farm's own.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge, type StatusBadgeProps } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { STATUS_KEY, type Instance, type InstanceStatus, type InstanceTab, type Protocol } from './protocol-model.ts';
import { ProtocolFormSheet } from './ProtocolFormSheet.tsx';
import { ApplySheet, InstanceSheet, OUTCOME_LABEL, useWrite } from './ProtocolSheets.tsx';
import { useProtocols } from './useProtocols.ts';

const TONE: Record<InstanceStatus, StatusBadgeProps['tone']> = {
  DRAFT: 'neutral',
  SCHEDULED: 'neutral',
  IN_PROGRESS: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'neutral',
  FAILED: 'destructive',
};

export function ProtocolsView({ tab, refreshKey }: { tab: InstanceTab; refreshKey: number }) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const { busy, run } = useWrite();

  const [open, setOpen] = useState<Instance | null>(null);
  const [applying, setApplying] = useState<{ protocolId: string | null } | null>(null);
  const [editing, setEditing] = useState<{ protocolId: string | null } | null>(null);
  const [deleting, setDeleting] = useState<Protocol | null>(null);
  const data = useProtocols(true, tab);
  const canApply = can(permissions, 'reproduction.create');
  const canEdit = can(permissions, 'reproduction.update');
  const canDelete = can(permissions, 'reproduction.delete');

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

  const remove = async (protocol: Protocol) => {
    const ok = await run(() => client.delete(`/reproduction/protocols/${protocol.id}`), 'repro.proto.form.deleted');
    setDeleting(null);
    if (ok) void data.reload();
  };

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
        {canApply ? (
          <Button label={t('repro.proto.form.new')} variant="secondary" onPress={() => setEditing({ protocolId: null })} testID="proto-new" />
        ) : null}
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
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: tokens.spacing.xs }}>
              {p.editable && canDelete ? (
                <Button
                  label={t('repro.proto.form.delete')}
                  accessibilityLabel={`${t('repro.proto.form.delete')}, ${p.name}`}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  onPress={() => setDeleting(p)}
                  testID={`proto-library-delete-${p.id}`}
                />
              ) : null}
              {p.editable && canEdit ? (
                <Button
                  label={t('repro.proto.form.edit')}
                  accessibilityLabel={`${t('repro.proto.form.edit')}, ${p.name}`}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  onPress={() => setEditing({ protocolId: p.id })}
                  testID={`proto-library-edit-${p.id}`}
                />
              ) : null}
              {canApply ? (
                <Button
                  label={t('repro.proto.apply')}
                  accessibilityLabel={`${t('repro.proto.apply')}, ${p.name}`}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  onPress={() => setApplying({ protocolId: p.id })}
                  testID={`proto-library-apply-${p.id}`}
                />
              ) : null}
            </View>
          </View>
        ))}
      </>
    );
  }

  return (
    <View style={{ gap: tokens.spacing.xs + 2 }} testID="proto-view">
      {body}
      {open ? <InstanceSheet instance={open} animal={nameOf(open)} onClose={() => setOpen(null)} onChanged={() => void data.reload()} /> : null}
      {editing ? (
        <ProtocolFormSheet protocolId={editing.protocolId} onClose={() => setEditing(null)} onSaved={() => void data.reload()} />
      ) : null}
      <ConfirmSheet
        visible={deleting !== null}
        title={t('repro.proto.form.deleteTitle')}
        message={t('repro.proto.form.deleteMessage', { name: deleting?.name ?? '' })}
        confirmLabel={t('repro.proto.form.delete')}
        tone="destructive"
        loading={busy}
        onConfirm={() => {
          if (deleting) void remove(deleting);
        }}
        onCancel={() => setDeleting(null)}
      />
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
