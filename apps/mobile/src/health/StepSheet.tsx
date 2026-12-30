/** One step of one animal (T4-S3): record it (only once due), move it to another day, or skip it. */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { Choice, FieldError, useOffline, useWriteError } from './action-common.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { dayToIso, isDue, type Cell } from './rounds-model.ts';
import { useRecordSteps } from './useRecordSteps.ts';

export interface StepTarget {
  /** `null` = a step that belongs to no course. */
  planId: string | null;
  cell: Cell;
  animal: string;
}

type Action = 'record' | 'move' | 'skip';

export interface StepSheetProps {
  target: StepTarget | null;
  canRecord: boolean;
  canManage: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}

export function StepSheet({ target, canRecord, canManage, onClose, onDone }: StepSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const offline = useOffline();
  const writeError = useWriteError();
  const record = useRecordSteps();

  const [action, setAction] = useState<Action | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [picking, setPicking] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  const recordable = target !== null && canRecord && isDue(target.cell.state);
  const actions: Action[] = [...(recordable ? (['record'] as const) : []), ...(canManage ? (['move', 'skip'] as const) : [])];

  useEffect(() => {
    setAction(recordable ? 'record' : null);
    setDay(null);
    setReason('');
    setPicking(false);
    setTried(false);
    setBusy(false);
    setError(null);
    saving.current = false;
  }, [target?.cell.taskId, recordable]);

  const save = async () => {
    setTried(true);
    if (!target || !action || (action === 'move' && !day) || saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      const id = encodeURIComponent(target.cell.taskId);
      const note = reason.trim() ? { reason: reason.trim() } : {};
      if (action === 'record') {
        const result = await record(target.planId, [target.cell.taskId]);
        if (result.error !== undefined) throw result.error;
      } else if (action === 'move') {
        await client.post(`/health/tasks/${id}/reschedule`, { newDueDateTime: dayToIso(day!), ...note });
      } else {
        await client.post(`/health/tasks/${id}/skip`, note);
      }
      onDone(t(`health.step.saved.${action}`, { name: target.animal }));
    } catch (e) {
      saving.current = false;
      setBusy(false);
      setError(writeError(e));
    }
  };

  return (
    <>
      <HealthSheetFrame
        visible={target !== null}
        title={target?.cell.title ?? ''}
        subtitle={target?.animal}
        onClose={onClose}
        busy={busy}
        error={error}
        notice={offline ? t('health.action.offline') : null}
        actions={[{ label: t('common.save'), onPress: () => void save(), loading: busy, disabled: offline || !action, testID: 'health-step-save' }]}
        testID="health-step"
      >
        <Choice
          label={t('health.step.what')}
          required
          options={actions.map((a) => ({ value: a, label: t(`health.step.action.${a}`) }))}
          value={action}
          onChange={setAction}
          testID="health-step-action"
        />
        {action === 'record' ? (
          <Text role="caption" color="mutedForeground">
            {t('health.step.recordHint')}
          </Text>
        ) : null}
        {action === 'move' ? (
          <>
            <Button
              label={day ? format.dateSafe(Date.parse(dayToIso(day))) : t('health.step.pickDay')}
              variant="secondary"
              onPress={() => setPicking(true)}
              testID="health-step-day"
            />
            <FieldError message={tried && !day ? t('health.step.dayRequired') : null} testID="health-step-day-error" />
          </>
        ) : null}
        {action === 'move' || action === 'skip' ? (
          <TextField
            label={t('health.step.reason')}
            optional
            value={reason}
            onChangeText={setReason}
            testID="health-step-reason"
          />
        ) : null}
      </HealthSheetFrame>
      <DatePickerSheet
        visible={picking}
        mode="single"
        value={day}
        onClose={() => setPicking(false)}
        onConfirmSingle={(value) => {
          setDay(value);
          setPicking(false);
        }}
      />
    </>
  );
}
