/**
 * Sheets of the Protocols view. `InstanceSheet`: the day-by-day plan with the writes an instance allows (complete or
 * undo a step, record AI, record the pregnancy outcome, cancel or fail). `ApplySheet`: template, cows, start date.
 * One sheet switches its content instead of stacking modals.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../auth/AuthProvider.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { Button } from '../components/actions/Button.tsx';
import { Skeleton } from '../components/display/Skeleton.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  OUTCOMES,
  STATUS_KEY,
  buildPlan,
  isActive,
  parseInstanceTasks,
  parseSteps,
  type Instance,
  type Outcome,
  type PlanRow,
  type Protocol,
} from './protocol-model.ts';

export const OUTCOME_LABEL: Record<Outcome, MessageKey> = {
  PREGNANT: 'repro.proto.outcome.pregnant',
  OPEN: 'repro.proto.outcome.open',
  PREGNANCY_LOSS: 'repro.proto.outcome.pregnancyLoss',
};

/** Runs one write; a failure shows the server's message and keeps the sheet open. */
export function useWrite() {
  const { t } = useLocale();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (write: () => Promise<unknown>, done: MessageKey): Promise<boolean> => {
      setBusy(true);
      try {
        await write();
        toast.show({ message: t(done), tone: 'success' });
        return true;
      } catch (error) {
        const message = error instanceof Error && error.message ? error.message : t('repro.proto.failed');
        toast.show({ message, tone: 'error' });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t, toast],
  );
  return { busy, run };
}

interface SemenOption {
  id: string;
  name: string;
}

type Mode = 'plan' | 'ai' | 'outcome' | 'close';

export function InstanceSheet({
  instance,
  animal,
  onClose,
  onChanged,
}: {
  instance: Instance;
  animal: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const { busy, run } = useWrite();

  const [mode, setMode] = useState<Mode>('plan');
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [semen, setSemen] = useState<SemenOption[]>([]);
  const [semenId, setSemenId] = useState('none');
  const [inseminator, setInseminator] = useState('');
  const [outcome, setOutcome] = useState<Outcome>('PREGNANT');
  const [closeAs, setCloseAs] = useState<'CANCELLED' | 'FAILED'>('CANCELLED');
  const [note, setNote] = useState('');

  const canUpdate = can(permissions, 'reproduction.update');
  const canTask = can(permissions, 'task.update');
  const active = isActive(instance.status);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [protocol, tasks] = await Promise.all([
        client.get<unknown>(`/reproduction/protocols/${instance.protocolId}`),
        client.get<unknown>('/tasks', { query: { cattleId: instance.cattleId, limit: 100 } }),
      ]);
      setPlan(buildPlan(parseSteps(protocol.data), parseInstanceTasks(tasks.data, instance.id), instance.startDate));
    } catch {
      setFailed(true);
    }
  }, [client, instance]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (mode !== 'ai') return;
    client
      .get<unknown>('/inventory/semen/batches', { query: { limit: 50 } })
      .then((res) => setSemen(Array.isArray(res.data) ? (res.data as SemenOption[]) : []))
      // No inventory permission: AI can still be recorded without a straw.
      .catch(() => setSemen([]));
  }, [mode, client]);

  const send = async (path: string, body: Record<string, unknown>, done: MessageKey) => {
    const ok = await run(() => client.post(`/reproduction/protocols/instances/${instance.id}/${path}`, body), done);
    if (ok) {
      onChanged();
      onClose();
    }
  };

  const setStep = async (taskId: string, undo: boolean) => {
    const ok = await run(
      () => client.post(`/tasks/${taskId}/${undo ? 'reopen' : 'complete'}`, {}),
      undo ? 'repro.proto.stepReopened' : 'repro.proto.stepDone',
    );
    if (ok) {
      await load();
      onChanged();
    }
  };

  const stepAction = (row: PlanRow) => {
    const button = (label: MessageKey, onPress: () => void, testID: string) => (
      <Button label={t(label)} variant="secondary" size="md" fullWidth={false} disabled={busy} onPress={onPress} testID={testID} />
    );
    if (row.step.type === 'AI') {
      if (instance.aiDoneAt) return <Text role="caption" color="mutedForeground">{t('repro.proto.step.done')}</Text>;
      return canUpdate && active ? button('repro.proto.recordAi', () => setMode('ai'), 'proto-record-ai') : null;
    }
    if (row.step.type === 'PREGNANCY_CHECK') {
      if (instance.outcomeAt) return <Text role="caption" color="mutedForeground">{t('repro.proto.step.done')}</Text>;
      return canUpdate && instance.aiDoneAt ? button('repro.proto.recordOutcome', () => setMode('outcome'), 'proto-record-outcome') : null;
    }
    const task = row.task;
    if (!task || task.status === 'CANCELLED' || !canTask) return null;
    const done = task.status === 'COMPLETED';
    return button(done ? 'repro.proto.undo' : 'repro.proto.markDone', () => void setStep(task.id, done), `proto-step-${task.id}`);
  };

  const stateOf = (row: PlanRow): MessageKey => {
    if (!row.task) return 'repro.proto.step.noTask';
    if (row.task.status === 'COMPLETED') return 'repro.proto.step.done';
    if (row.task.status === 'CANCELLED') return 'repro.proto.step.cancelled';
    return row.task.overdue ? 'repro.proto.step.overdue' : 'repro.proto.step.upcoming';
  };

  const back = <Button label={t('common.cancel')} variant="secondary" onPress={() => setMode('plan')} disabled={busy} />;

  return (
    <SheetModal visible onRequestClose={mode === 'plan' ? onClose : () => setMode('plan')} dismissable={!busy} testID="proto-instance-sheet">
      <View style={{ gap: tokens.spacing.sm, padding: tokens.spacing.md }}>
        <SheetTitle>{instance.protocolName}</SheetTitle>
        <Text role="caption" color="mutedForeground">
          {animal}
        </Text>

        {mode === 'plan' ? (
          <>
            {failed ? (
              <>
                <Text color="destructiveText">{t('repro.proto.failed')}</Text>
                <Button label={t('common.retry')} variant="secondary" onPress={() => void load()} />
              </>
            ) : plan === null ? (
              <Skeleton width="100%" height={120} />
            ) : (
              plan.map((row, i) => (
                <View
                  key={`${row.step.day}-${i}`}
                  style={{ gap: tokens.spacing.xs, borderTopWidth: 1, borderColor: colors.border, paddingTop: tokens.spacing.xs }}
                >
                  <Text role="body" color="popoverForeground" style={{ fontWeight: '600' }}>
                    {t('repro.proto.day', { day: format.numberSafe(row.step.day) })} · {row.step.title}
                  </Text>
                  <Text role="caption" color={row.task?.overdue && row.task.status !== 'COMPLETED' ? 'destructiveText' : 'mutedForeground'}>
                    {[format.dateSafe(new Date(row.date)), t(stateOf(row)), row.step.instruction].filter(Boolean).join(' · ')}
                  </Text>
                  <View style={{ alignItems: 'flex-end' }}>{stepAction(row)}</View>
                </View>
              ))
            )}
            {canUpdate && active ? (
              <Button label={t('repro.proto.stop')} variant="secondary" onPress={() => setMode('close')} testID="proto-close" />
            ) : null}
            <Button label={t('common.close')} variant="secondary" onPress={onClose} />
          </>
        ) : null}

        {mode === 'ai' ? (
          <>
            {semen.length > 0 ? (
              <FilterChips
                options={[{ id: 'none', name: t('repro.proto.noStraw') }, ...semen].map((s) => ({ key: s.id, label: s.name }))}
                selected={semenId}
                onSelect={setSemenId}
                accessibilityLabel={t('repro.proto.semen')}
              />
            ) : null}
            <TextField label={t('repro.proto.inseminator')} value={inseminator} onChangeText={setInseminator} optional />
            <TextField label={t('repro.proto.notes')} value={note} onChangeText={setNote} optional multiline />
            <Button
              label={t('repro.proto.recordAi')}
              loading={busy}
              testID="proto-ai-save"
              onPress={() =>
                void send(
                  'ai',
                  {
                    semenBatchId: semenId === 'none' ? undefined : semenId,
                    inseminator: inseminator.trim() || undefined,
                    notes: note.trim() || undefined,
                  },
                  'repro.proto.aiSaved',
                )
              }
            />
            {back}
          </>
        ) : null}

        {mode === 'outcome' ? (
          <>
            <FilterChips
              options={OUTCOMES.map((o) => ({ key: o, label: t(OUTCOME_LABEL[o]), testID: `proto-outcome-${o}` }))}
              selected={outcome}
              onSelect={setOutcome}
              accessibilityLabel={t('repro.proto.recordOutcome')}
            />
            <TextField label={t('repro.proto.notes')} value={note} onChangeText={setNote} optional multiline />
            <Button
              label={t('repro.proto.recordOutcome')}
              loading={busy}
              testID="proto-outcome-save"
              onPress={() => void send('outcome', { outcome, notes: note.trim() || undefined }, 'repro.proto.outcomeSaved')}
            />
            {back}
          </>
        ) : null}

        {mode === 'close' ? (
          <>
            <FilterChips
              options={(['CANCELLED', 'FAILED'] as const).map((s) => ({ key: s, label: t(`repro.proto.tab.${STATUS_KEY[s]}`) }))}
              selected={closeAs}
              onSelect={setCloseAs}
              accessibilityLabel={t('repro.proto.stop')}
            />
            <TextField label={t('repro.proto.reason')} value={note} onChangeText={setNote} optional multiline />
            <Button
              label={t('repro.proto.stop')}
              variant="destructive"
              loading={busy}
              testID="proto-close-save"
              onPress={() => void send('close', { status: closeAs, reason: note.trim() || undefined }, 'repro.proto.stopped')}
            />
            {back}
          </>
        ) : null}
      </View>
    </SheetModal>
  );
}

export function ApplySheet({
  protocols,
  initialId,
  onClose,
  onApplied,
}: {
  protocols: Protocol[];
  initialId: string | null;
  onClose: () => void;
  onApplied: () => void;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { client } = useAuth();
  const { busy, run } = useWrite();

  const [protocolId, setProtocolId] = useState(initialId ?? protocols[0]?.id ?? '');
  const [cows, setCows] = useState<string[]>([]);
  const [start, setStart] = useState(todayIso());
  const [picking, setPicking] = useState<'cows' | 'date' | null>(null);

  const apply = async () => {
    const ok = await run(
      () => client.post('/reproduction/protocols/apply', { protocolId, cattleIds: cows, startDate: start }),
      'repro.proto.applied',
    );
    if (ok) {
      onApplied();
      onClose();
    }
  };

  return (
    <>
      <SheetModal visible={picking === null} onRequestClose={onClose} dismissable={!busy} testID="proto-apply-sheet">
        <View style={{ gap: tokens.spacing.sm, padding: tokens.spacing.md }}>
          <SheetTitle>{t('repro.proto.apply')}</SheetTitle>
          <FilterChips
            options={protocols.map((p) => ({ key: p.id, label: p.name, testID: `proto-apply-${p.id}` }))}
            selected={protocolId}
            onSelect={setProtocolId}
            accessibilityLabel={t('repro.proto.template')}
          />
          <Button
            label={cows.length > 0 ? t('repro.proto.cowsChosen', { count: format.numberSafe(cows.length) }) : t('repro.proto.chooseCows')}
            variant="secondary"
            onPress={() => setPicking('cows')}
            testID="proto-apply-cows"
          />
          <Button
            label={t('repro.proto.startOn', { date: format.dateSafe(new Date(start)) })}
            variant="secondary"
            onPress={() => setPicking('date')}
          />
          <Button
            label={t('repro.proto.apply')}
            loading={busy}
            disabled={!protocolId || cows.length === 0}
            onPress={() => void apply()}
            testID="proto-apply-save"
          />
          <Button label={t('common.cancel')} variant="secondary" onPress={onClose} disabled={busy} />
        </View>
      </SheetModal>
      <AnimalPickerModal
        visible={picking === 'cows'}
        mode="multi"
        eventType="BREEDING"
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
