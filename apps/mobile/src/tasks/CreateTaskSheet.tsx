/**
 * Create-task sheet (WP12, T2): the phone version of the web `CreateTaskSheet`. Name, optional details, category,
 * priority, due day (09:00 local, same as web), optional assignee (active team members, only with `team.read`),
 * optional cows (the shared AnimalPickerModal; one cow = `relatedCattleId`, several = `cattleIds`) and a repeat
 * (none / daily / weekly / monthly). Online-only: task creation is not in ADR-006's queueable writes, so offline
 * disables Save with a note (same contract as the Inventory forms). A server 400/409 message is shown in the pinned
 * header line; the form keeps what the user typed.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { DatePill } from '../components/forms/DatePill.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { TASK_CATEGORY_KEY, TASK_PRIORITY_KEY } from '../cattle/workspace/TaskDetailSheet.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  CREATE_RECURRENCES,
  TASK_CATEGORIES,
  TASK_NAME_MAX,
  TASK_PRIORITIES,
  buildCreateTaskPayload,
  cowLabel,
  emptyCreateValues,
  parseTeamMembers,
  validateCreateTask,
  type CreateRecurrence,
  type CreateTaskErrors,
  type CreateTaskValues,
  type TeamMemberOption,
} from './tasks-model.ts';

const RECURRENCE_KEY: Record<CreateRecurrence, MessageKey> = {
  NONE: 'tasks.create.repeat.none',
  DAILY: 'cattle.workspace.tasks.recurrence.daily',
  WEEKLY: 'cattle.workspace.tasks.recurrence.weekly',
  MONTHLY: 'cattle.workspace.tasks.recurrence.monthly',
};

export interface CreateTaskSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Called with the created task's name after a successful save. */
  onCreated: (name: string) => void;
  testID?: string;
}

function dayLabel(iso: string, format: ReturnType<typeof useFormat>): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return '';
  return format.dateSafe(new Date(y, m - 1, d));
}

export function CreateTaskSheet({ visible, onClose, onCreated, testID = 'tasks-create-sheet' }: CreateTaskSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { client, permissions } = useAuth();
  const sync = useSync();
  const offline = sync.snapshot.state === 'offline';
  const canReadTeam = can(permissions, 'team.read');

  const [values, setValues] = useState<CreateTaskValues>(() => emptyCreateValues(todayIso()));
  const [errors, setErrors] = useState<CreateTaskErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [team, setTeam] = useState<TeamMemberOption[]>([]);
  const [cowNames, setCowNames] = useState<string[]>([]);
  const [dateOpen, setDateOpen] = useState(false);
  const [cowsOpen, setCowsOpen] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setValues(emptyCreateValues(todayIso()));
    setErrors({});
    setFormError(null);
    setCowNames([]);
  }, [visible]);

  // Assignee choices: active team members, fetched once per open and only for a role that may read the team.
  useEffect(() => {
    if (!visible || !canReadTeam) return;
    let active = true;
    client
      .get<unknown>('/settings/team')
      .then((res) => {
        if (active) setTeam(parseTeamMembers(res.data));
      })
      .catch(() => {
        if (active) setTeam([]);
      });
    return () => {
      active = false;
    };
  }, [visible, canReadTeam, client]);

  const set = useCallback(<K extends keyof CreateTaskValues>(key: K, value: CreateTaskValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const submit = async () => {
    if (submitting) return;
    const found = validateCreateTask(values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError(t('tasks.create.fixErrors'));
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post('/tasks', buildCreateTaskPayload(values));
      onCreated(values.name.trim());
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      setFormError(message || t('tasks.create.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} dismissable={!submitting} testID={testID}>
        <View style={{ gap: tokens.spacing.md }}>
          <SheetTitle>{t('tasks.create.title')}</SheetTitle>
          {formError ? (
            <Text role="label" color="destructiveText" testID="tasks-create-error">
              {formError}
            </Text>
          ) : null}
          {offline ? (
            <Text role="label" color="warningText" testID="tasks-create-offline">
              {t('inventory.form.offlineDisabled')}
            </Text>
          ) : null}

          <TextField
            label={t('tasks.create.name')}
            value={values.name}
            onChangeText={(v) => set('name', v)}
            error={errors.name ? t(errors.name) : undefined}
            maxLength={TASK_NAME_MAX}
            testID="tasks-create-name"
          />
          <TextField
            label={t('tasks.create.details')}
            value={values.details}
            onChangeText={(v) => set('details', v)}
            optional
            multiline
            testID="tasks-create-details"
          />

          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('tasks.create.category')}
            </Text>
            <ChipGroup accessibilityLabel={t('tasks.create.category')}>
              {TASK_CATEGORIES.map((c) => (
                <Chip
                  key={c}
                  label={t(TASK_CATEGORY_KEY[c])}
                  selected={values.category === c}
                  onPress={() => set('category', c)}
                  testID={`tasks-create-category-${c}`}
                />
              ))}
            </ChipGroup>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('tasks.create.priority')}
            </Text>
            <ChipGroup accessibilityLabel={t('tasks.create.priority')}>
              {TASK_PRIORITIES.map((p) => (
                <Chip
                  key={p}
                  label={t(TASK_PRIORITY_KEY[p])}
                  selected={values.priority === p}
                  onPress={() => set('priority', p)}
                  testID={`tasks-create-priority-${p}`}
                />
              ))}
            </ChipGroup>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('tasks.create.due')}
            </Text>
            <View style={{ flexDirection: 'row' }}>
              <DatePill
                label={dayLabel(values.dueDate, format)}
                accessibilityLabel={t('tasks.create.due')}
                onPress={() => setDateOpen(true)}
                testID="tasks-create-due"
              />
            </View>
            {errors.dueDate ? (
              <Text role="caption" color="destructiveText">
                {t(errors.dueDate)}
              </Text>
            ) : null}
          </View>

          {canReadTeam && team.length > 0 ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="mutedForeground">
                {t('tasks.create.assignee')}
              </Text>
              <ChipGroup accessibilityLabel={t('tasks.create.assignee')}>
                <Chip
                  label={t('cattle.workspace.tasks.unassigned')}
                  selected={values.assignedToId === null}
                  onPress={() => set('assignedToId', null)}
                  testID="tasks-create-assignee-none"
                />
                {team.map((m) => (
                  <Chip
                    key={m.id}
                    label={m.name}
                    selected={values.assignedToId === m.id}
                    onPress={() => set('assignedToId', m.id)}
                    testID={`tasks-create-assignee-${m.id}`}
                  />
                ))}
              </ChipGroup>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('tasks.create.cows')}
            </Text>
            {cowNames.length > 0 ? (
              <Text role="label" color="foreground" testID="tasks-create-cows-summary">
                {cowNames.join(', ')}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              <Button
                label={t(cowNames.length > 0 ? 'tasks.create.cowsChange' : 'tasks.create.cowsPick')}
                variant="secondary"
                size="md"
                fullWidth={false}
                onPress={() => setCowsOpen(true)}
                testID="tasks-create-cows"
              />
              {cowNames.length > 0 ? (
                <Button
                  label={t('common.clear')}
                  variant="ghost"
                  size="md"
                  fullWidth={false}
                  onPress={() => {
                    set('cattleIds', []);
                    setCowNames([]);
                  }}
                  testID="tasks-create-cows-clear"
                />
              ) : null}
            </View>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="mutedForeground">
              {t('tasks.create.repeat')}
            </Text>
            <ChipGroup accessibilityLabel={t('tasks.create.repeat')}>
              {CREATE_RECURRENCES.map((r) => (
                <Chip
                  key={r}
                  label={t(RECURRENCE_KEY[r])}
                  selected={values.recurrence === r}
                  onPress={() => set('recurrence', r)}
                  testID={`tasks-create-repeat-${r}`}
                />
              ))}
            </ChipGroup>
          </View>

          <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button
                label={t('common.cancel')}
                variant="secondary"
                size="md"
                disabled={submitting}
                onPress={onClose}
                testID="tasks-create-cancel"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label={t('tasks.create.save')}
                variant="primary"
                size="md"
                loading={submitting}
                disabled={offline}
                onPress={() => void submit()}
                testID="tasks-create-save"
              />
            </View>
          </View>
        </View>
      </SheetModal>

      <DatePickerSheet
        visible={dateOpen}
        mode="single"
        value={values.dueDate}
        title={t('tasks.create.due')}
        onClose={() => setDateOpen(false)}
        onConfirmSingle={(date) => {
          if (date) set('dueDate', date.slice(0, 10));
          setDateOpen(false);
        }}
        testID="tasks-create-date-sheet"
      />
      <AnimalPickerModal
        visible={cowsOpen}
        mode="multi"
        title={t('tasks.create.cows')}
        onClose={() => setCowsOpen(false)}
        onConfirm={(selected) => {
          set(
            'cattleIds',
            selected.map((c) => c.id),
          );
          setCowNames(selected.map((c) => cowLabel({ id: c.id, tagNumber: c.tagNumber, name: c.name })));
          setCowsOpen(false);
        }}
        testID="tasks-create-animal-picker"
      />
    </>
  );
}
