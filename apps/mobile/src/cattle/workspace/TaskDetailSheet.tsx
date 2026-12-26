/**
 * TaskDetailSheet: bottom sheet displaying full cow task details and actions
 * (Mark Complete with offline outbox fallback, Snooze via quick presets or DatePickerSheet,
 * and Skip/Cancel with optional note).
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { StatusBadge, type StatusTone } from '../../components/display/StatusBadge.tsx';
import { useOptionalToast } from '../../components/feedback/Toast.tsx';
import { TextField } from '../../components/forms/TextField.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../../components/picker/DatePickerSheet.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { useFormat, type Formatters } from '../../i18n/useFormat.ts';
import { useSync } from '../../offline/SyncProvider.tsx';
import { can } from '../../permissions/can.ts';
import { useLocale, type TranslateFn } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing } from '../../theme/tokens.ts';
import {
  addDaysIso,
  cleanTaskDetails,
  parseLocalDayMs,
  taskDueDayDiff,
  todayIso,
  userInitials,
  type CowTaskCattleRef,
  type CowTaskHistoryAction,
  type CowTaskItem,
  type TaskCategory,
  type TaskDisplayStatus,
  type TaskPriority,
  type TaskRecurrence,
} from '../cattle-detail-model.ts';
import { CalendarClockIcon } from '../CattleIcons.tsx';
import { KeyboardScrollView } from '../../components/internal/KeyboardRoom.tsx';

export const TASK_CATEGORY_KEY: Record<TaskCategory, MessageKey> = {
  FEEDING: 'cattle.workspace.tasks.category.feeding',
  HEALTHCARE: 'cattle.workspace.tasks.category.healthcare',
  BREEDING: 'cattle.workspace.tasks.category.breeding',
  MAINTENANCE: 'cattle.workspace.tasks.category.maintenance',
  MILKING: 'cattle.workspace.tasks.category.milking',
  CALF_CARE: 'cattle.workspace.tasks.category.calfCare',
  GENERAL: 'cattle.workspace.tasks.category.general',
};

export const TASK_PRIORITY_KEY: Record<TaskPriority, MessageKey> = {
  HIGH: 'cattle.workspace.tasks.priority.high',
  MEDIUM: 'cattle.workspace.tasks.priority.medium',
  LOW: 'cattle.workspace.tasks.priority.low',
};

export const TASK_STATUS_KEY: Record<TaskDisplayStatus, MessageKey> = {
  pending: 'cattle.workspace.tasks.status.pending',
  in_progress: 'cattle.workspace.tasks.status.inProgress',
  completed: 'cattle.workspace.tasks.status.completed',
  blocked: 'cattle.workspace.tasks.status.blocked',
  cancelled: 'cattle.workspace.tasks.status.cancelled',
  overdue: 'cattle.workspace.tasks.status.overdue',
};

const TASK_RECURRENCE_KEY: Record<TaskRecurrence, MessageKey> = {
  DAILY: 'cattle.workspace.tasks.recurrence.daily',
  WEEKLY: 'cattle.workspace.tasks.recurrence.weekly',
  MONTHLY: 'cattle.workspace.tasks.recurrence.monthly',
  EVERY_N_DAYS: 'cattle.workspace.tasks.recurrence.everyNDays',
};

const TASK_HISTORY_KEY: Record<CowTaskHistoryAction, MessageKey> = {
  CREATED: 'cattle.workspace.tasks.history.created',
  UPDATED: 'cattle.workspace.tasks.history.updated',
  COMPLETED: 'cattle.workspace.tasks.history.completed',
  REOPENED: 'cattle.workspace.tasks.history.reopened',
  CANCELLED: 'cattle.workspace.tasks.history.cancelled',
};

export interface TaskDetailSheetProps {
  task: CowTaskItem | null;
  onClose: () => void;
  onTaskUpdated?: () => void;
  testID?: string;
}

export function taskStatusTone(displayStatus: TaskDisplayStatus): StatusTone {
  switch (displayStatus) {
    case 'overdue':
      return 'destructive';
    case 'in_progress':
      return 'info';
    case 'blocked':
      return 'warning';
    case 'completed':
      return 'success';
    case 'cancelled':
    case 'pending':
    default:
      return 'neutral';
  }
}

export function formatTaskDueLabel(
  task: Pick<CowTaskItem, 'dueAt' | 'displayStatus'>,
  t: TranslateFn,
  format: Formatters,
  today: string = todayIso(),
): { dateText: string; relativeText: string; combined: string; isOverdue: boolean } {
  const isOverdue = task.displayStatus === 'overdue';
  const dayMs = task.dueAt ? parseLocalDayMs(task.dueAt) : Number.NaN;
  const dateText = Number.isFinite(dayMs) ? format.dateSafe(dayMs) : '';
  const diff = task.dueAt ? taskDueDayDiff(task.dueAt, today) : null;

  let relativeText = '';
  if (diff !== null) {
    if (diff < 0) {
      relativeText = t('cattle.workspace.tasks.due.overdueDays', {
        days: format.numberSafe(Math.abs(diff)),
      });
    } else if (diff === 0) {
      relativeText = isOverdue
        ? t('cattle.workspace.tasks.due.overdue')
        : t('cattle.workspace.tasks.due.today');
    } else if (diff === 1) {
      relativeText = t('cattle.workspace.tasks.due.tomorrow');
    } else {
      relativeText = t('cattle.workspace.tasks.due.inDays', {
        days: format.numberSafe(diff),
      });
    }
  } else if (isOverdue) {
    relativeText = t('cattle.workspace.tasks.due.overdue');
  }

  const combined =
    dateText && relativeText ? `${dateText} · ${relativeText}` : dateText || relativeText;

  return {
    dateText,
    relativeText,
    combined,
    isOverdue: isOverdue || (diff !== null && diff < 0),
  };
}

function formatCowRef(c: CowTaskCattleRef): string {
  return c.name ? `${c.tagNumber} — ${c.name}` : c.tagNumber;
}

function formatTaskCows(task: CowTaskItem): string | null {
  if (task.relatedCattle) return formatCowRef(task.relatedCattle);
  if (task.cattleTags.length === 0) return null;
  return task.cattleTags.map(formatCowRef).join(', ');
}

function buildSnoozeIso(baseDateIso: string, taskDueAt: string): string {
  const timeSuffix =
    taskDueAt.length > 10 && taskDueAt[10] === 'T' ? taskDueAt.slice(10) : 'T09:00:00.000Z';
  return `${baseDateIso.slice(0, 10)}${timeSuffix}`;
}

export function TaskDetailSheet({
  task,
  onClose,
  onTaskUpdated,
  testID = 'task-detail-sheet',
}: TaskDetailSheetProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { client, permissions } = useAuth();
  const sync = useSync();
  const toast = useOptionalToast();

  const [lastTask, setLastTask] = useState<CowTaskItem | null>(task);
  if (task && task !== lastTask) {
    setLastTask(task);
  }
  const activeTask = task ?? lastTask;

  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState('');

  useEffect(() => {
    setErrorMessage(null);
    setSnoozeOpen(false);
    setDatePickerOpen(false);
    setCancelOpen(false);
    setCancelNote('');
  }, [task?.id]);

  const canComplete = can(permissions, 'task.complete');
  const canUpdate = can(permissions, 'task.update');

  const isClosed =
    activeTask?.displayStatus === 'completed' || activeTask?.displayStatus === 'cancelled';

  const handleComplete = async () => {
    if (!activeTask || busy) return;
    setBusy(true);
    setErrorMessage(null);
    const path = `/tasks/${encodeURIComponent(activeTask.id)}/complete`;

    try {
      if (sync.ready && sync.snapshot.state === 'offline') {
        await sync.enqueue({ endpoint: 'task.complete', method: 'POST', path, body: {} });
        toast?.show({ message: t('cattle.workspace.tasks.sheet.queuedOffline') });
        onTaskUpdated?.();
        onClose();
        return;
      }

      await client.post(path, {});
      onTaskUpdated?.();
      onClose();
    } catch (err) {
      if (err instanceof NetworkError && sync.ready) {
        try {
          await sync.enqueue({ endpoint: 'task.complete', method: 'POST', path, body: {} });
          toast?.show({ message: t('cattle.workspace.tasks.sheet.queuedOffline') });
          onTaskUpdated?.();
          onClose();
          return;
        } catch {
          // Fall through to error message
        }
      }
      setErrorMessage(
        err instanceof ApiError ? err.message : t('cattle.workspace.tasks.sheet.actionError'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSnoozeToDate = async (targetDateIso: string) => {
    if (!activeTask || busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const dueAt = buildSnoozeIso(targetDateIso, activeTask.dueAt);
      await client.patch(`/tasks/${encodeURIComponent(activeTask.id)}`, { dueAt });
      onTaskUpdated?.();
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : t('cattle.workspace.tasks.sheet.actionError'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSnoozeDays = async (days: number) => {
    if (!activeTask) return;
    const today = todayIso();
    const currentDue = activeTask.dueAt.slice(0, 10);
    const base = /^\d{4}-\d{2}-\d{2}$/.test(currentDue) && currentDue >= today ? currentDue : today;
    await handleSnoozeToDate(addDaysIso(base, days));
  };

  const handleCancelConfirm = async () => {
    if (!activeTask || busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const trimmed = cancelNote.trim();
      await client.post(`/tasks/${encodeURIComponent(activeTask.id)}/cancel`, {
        ...(trimmed ? { notes: trimmed } : {}),
      });
      onTaskUpdated?.();
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : t('cattle.workspace.tasks.sheet.actionError'),
      );
    } finally {
      setBusy(false);
    }
  };

  const dueInfo = activeTask
    ? formatTaskDueLabel(activeTask, t, format)
    : { dateText: '', relativeText: '', combined: '', isOverdue: false };
  const cleanedDetails = activeTask ? cleanTaskDetails(activeTask.details) : null;
  const cowsText = activeTask ? formatTaskCows(activeTask) : null;

  return (
    <>
      <SheetModal
        visible={task !== null}
        onRequestClose={onClose}
        dismissable={!busy}
        testID={testID}
        scrollable={false}
        maxHeightFraction={0.92}
      >
        {activeTask ? (
          <View style={{ flexShrink: 1, gap: spacing.md }}>
            {/* Header */}
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
              <View style={{ flex: 1, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  {activeTask.reference ? (
                    <Text role="caption" weight="semibold" color="mutedForeground">
                      {activeTask.reference}
                    </Text>
                  ) : null}
                  <StatusBadge
                    tone={taskStatusTone(activeTask.displayStatus)}
                    label={t(TASK_STATUS_KEY[activeTask.displayStatus])}
                    testID="task-detail-status-badge"
                  />
                  {activeTask.priority === 'HIGH' ? (
                    <StatusBadge
                      tone="destructive"
                      label={t(TASK_PRIORITY_KEY.HIGH)}
                      testID="task-detail-priority-badge"
                    />
                  ) : null}
                </View>
                <SheetTitle>{activeTask.name}</SheetTitle>
              </View>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('cattle.workspace.tasks.sheet.close')}
                pressedStyle="overlay"
                onPress={onClose}
                disabled={busy}
                testID="btn-close-task-detail"
                style={{
                  minWidth: 48,
                  minHeight: 48,
                  borderRadius: radius.md,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                }}
              >
                <Text role="body" weight="semibold">
                  ✕
                </Text>
              </PressableSurface>
            </View>

            {/* Scrolling body: description, facts, activity. The actions below stay pinned (LESSONS 2026-12-16). */}
            <KeyboardScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ gap: spacing.md, paddingBottom: spacing.sm }}
              showsVerticalScrollIndicator={false}
              testID="task-detail-body"
            >
            {/* Description */}
            {cleanedDetails ? (
              <View style={{ gap: 4 }}>
                <Text role="caption" color="mutedForeground">
                  {t('cattle.workspace.tasks.sheet.description')}
                </Text>
                <Text role="body" color="foreground">
                  {cleanedDetails}
                </Text>
              </View>
            ) : null}

            {/* Info Grid */}
            <View
              style={{
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
                padding: 12,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('cattle.workspace.tasks.sheet.dueDate')}
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <CalendarClockIcon
                      size={14}
                      color={dueInfo.isOverdue ? colors.destructiveText : colors.foreground}
                    />
                    <Text
                      role="body"
                      weight="semibold"
                      color={dueInfo.isOverdue ? 'destructiveText' : 'foreground'}
                      style={{ flex: 1 }}
                    >
                      {dueInfo.combined || '—'}
                    </Text>
                  </View>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('cattle.workspace.tasks.sheet.category')}
                  </Text>
                  <Text role="body" weight="semibold">
                    {t(TASK_CATEGORY_KEY[activeTask.category])}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('cattle.workspace.tasks.sheet.priority')}
                  </Text>
                  <Text role="body" weight="semibold">
                    {t(TASK_PRIORITY_KEY[activeTask.priority])}
                  </Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('cattle.workspace.tasks.sheet.recurrence')}
                  </Text>
                  <Text role="body" weight="semibold">
                    {activeTask.recurring && activeTask.recurrenceType
                      ? t(TASK_RECURRENCE_KEY[activeTask.recurrenceType])
                      : t('cattle.workspace.tasks.oneOff')}
                  </Text>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text role="caption" color="mutedForeground">
                    {t('cattle.workspace.tasks.sheet.assignedTo')}
                  </Text>
                  {activeTask.assignedTo ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: radius.full,
                          backgroundColor: colors.muted,
                          borderWidth: 1,
                          borderColor: colors.border,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text role="caption" weight="semibold" style={{ fontSize: 10 }}>
                          {userInitials(activeTask.assignedTo.name)}
                        </Text>
                      </View>
                      <Text role="body" weight="semibold" style={{ flex: 1 }}>
                        {activeTask.assignedTo.name}
                      </Text>
                    </View>
                  ) : (
                    <Text role="body" color="mutedForeground">
                      {t('cattle.workspace.tasks.unassigned')}
                    </Text>
                  )}
                </View>
                {cowsText ? (
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text role="caption" color="mutedForeground">
                      {t('cattle.workspace.tasks.sheet.cows')}
                    </Text>
                    <Text role="body" weight="semibold">
                      {cowsText}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Activity / History */}
            {activeTask.history.length > 0 ? (
              <View style={{ gap: 6 }}>
                <Text role="caption" color="mutedForeground">
                  {t('cattle.workspace.tasks.sheet.activity')}
                </Text>
                <View
                  style={{
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    padding: 12,
                    gap: 8,
                  }}
                >
                  {activeTask.history.map((h, idx) => {
                    const ts = h.createdAt ? Date.parse(h.createdAt) : Number.NaN;
                    const tsLabel = Number.isFinite(ts) ? format.dateTimeSafe(ts) : '';
                    return (
                      <View
                        key={h.id}
                        style={{
                          gap: 2,
                          paddingBottom: idx < activeTask.history.length - 1 ? 8 : 0,
                          borderBottomWidth: idx < activeTask.history.length - 1 ? 1 : 0,
                          borderBottomColor: colors.border,
                        }}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                          <Text role="body" weight="semibold" style={{ flex: 1 }}>
                            {t(TASK_HISTORY_KEY[h.action])}
                            {h.actorName ? ` — ${h.actorName}` : ''}
                          </Text>
                          {tsLabel ? (
                            <Text role="caption" color="mutedForeground">
                              {tsLabel}
                            </Text>
                          ) : null}
                        </View>
                        {h.note ? (
                          <Text role="caption" color="mutedForeground">
                            {h.note}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            </KeyboardScrollView>

            {/* Pinned footer: snooze / skip panels, error and the action buttons never scroll away. */}
            <View testID="task-detail-footer" style={{ gap: spacing.md }}>
            {/* Inline Snooze Options */}
            {snoozeOpen && !isClosed ? (
              <View
                testID="task-snooze-panel"
                style={{
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  padding: 12,
                  gap: 8,
                }}
              >
                <Text role="caption" weight="semibold">
                  {t('cattle.workspace.tasks.sheet.snoozeTitle')}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    variant="secondary"
                    size="md"
                    label={t('cattle.workspace.tasks.sheet.snoozePlus1')}
                    onPress={() => void handleSnoozeDays(1)}
                    disabled={busy}
                    testID="btn-snooze-1d"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    label={t('cattle.workspace.tasks.sheet.snoozePlus3')}
                    onPress={() => void handleSnoozeDays(3)}
                    disabled={busy}
                    testID="btn-snooze-3d"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    label={t('cattle.workspace.tasks.sheet.snoozePlus7')}
                    onPress={() => void handleSnoozeDays(7)}
                    disabled={busy}
                    testID="btn-snooze-7d"
                  />
                  <Button
                    variant="secondary"
                    size="md"
                    label={t('cattle.workspace.tasks.sheet.snoozePickDate')}
                    onPress={() => setDatePickerOpen(true)}
                    disabled={busy}
                    testID="btn-snooze-pick-date"
                  />
                </View>
              </View>
            ) : null}

            {/* Inline Skip / Cancel Note */}
            {cancelOpen && !isClosed ? (
              <View
                testID="task-cancel-panel"
                style={{
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  padding: 12,
                  gap: 10,
                }}
              >
                <TextField
                  label={t('cattle.workspace.tasks.sheet.cancelNoteLabel')}
                  optional
                  multiline
                  value={cancelNote}
                  onChangeText={setCancelNote}
                  placeholder={t('cattle.workspace.tasks.sheet.cancelNotePlaceholder')}
                  disabled={busy}
                  testID="input-cancel-note"
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      variant="secondary"
                      size="md"
                      label={t('cattle.workspace.tasks.sheet.cancelBack')}
                      onPress={() => {
                        setCancelOpen(false);
                        setCancelNote('');
                      }}
                      disabled={busy}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      variant="destructive"
                      size="md"
                      label={t('cattle.workspace.tasks.sheet.cancelConfirm')}
                      onPress={() => void handleCancelConfirm()}
                      loading={busy}
                      disabled={busy}
                      testID="btn-confirm-cancel-task"
                    />
                  </View>
                </View>
              </View>
            ) : null}

            {/* Error Banner */}
            {errorMessage ? (
              <View
                testID="task-detail-error"
                style={{
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: colors.destructive,
                  backgroundColor: colors.destructiveTint,
                  padding: 10,
                }}
              >
                <Text role="caption" color="destructiveText" weight="semibold">
                  {errorMessage}
                </Text>
              </View>
            ) : null}

            {/* Action Buttons */}
            {!isClosed && (canComplete || canUpdate) ? (
              <View style={{ gap: 8 }}>
                {canComplete ? (
                  <Button
                    variant="primary"
                    size="lg"
                    label={t('cattle.workspace.tasks.sheet.markComplete')}
                    onPress={() => void handleComplete()}
                    loading={busy}
                    disabled={busy}
                    testID="btn-complete-task"
                  />
                ) : null}
                {canUpdate ? (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        variant="secondary"
                        size="md"
                        label={t('cattle.workspace.tasks.sheet.snooze')}
                        onPress={() => {
                          setCancelOpen(false);
                          setSnoozeOpen((v) => !v);
                        }}
                        disabled={busy}
                        testID="btn-snooze-task"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        variant="secondary"
                        size="md"
                        label={t('cattle.workspace.tasks.sheet.skipCancel')}
                        onPress={() => {
                          setSnoozeOpen(false);
                          setCancelOpen((v) => !v);
                        }}
                        disabled={busy}
                        testID="btn-cancel-task"
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
            </View>
          </View>
        ) : (
          <SheetTitle>{t('cattle.workspace.overview.tasksTitle')}</SheetTitle>
        )}
      </SheetModal>

      <DatePickerSheet
        visible={datePickerOpen}
        onClose={() => setDatePickerOpen(false)}
        mode="single"
        value={activeTask?.dueAt ? activeTask.dueAt.slice(0, 10) : todayIso()}
        minDate={todayIso()}
        title={t('cattle.workspace.tasks.sheet.snoozeTitle')}
        onConfirmSingle={(date) => {
          setDatePickerOpen(false);
          if (date) {
            void handleSnoozeToDate(date);
          }
        }}
      />
    </>
  );
}
