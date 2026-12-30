/**
 * Create-task sheet (WP12, T2). One flat form, no hidden section: required fields first (task name, due date,
 * priority, each marked with a red "*"), then the optional ones, each labelled "(Optional)" (category, assign to,
 * animals, repeat, details). Due date has Today / Tomorrow / Pick date quick chips. Pinned-footer rule (LESSONS
 * 2026-12-16): fixed header (title, close, error / offline lines), a scrolling body, and a fixed footer with Cancel
 * beside Create task that never scrolls. Online-only: task creation is not in ADR-006's queueable writes, so offline
 * disables Create with a note. A server 400/409 message is shown in the fixed header; the form keeps what the user
 * typed. Assignee needs `team.read`; one animal = `relatedCattleId`, several = `cattleIds`.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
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
  addDaysIso,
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
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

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

/** Label of a chip group / picker: required ones carry a red "*", the others say "(Optional)". */
function FieldHeader({ label, required = false }: { label: string; required?: boolean }) {
  const { t } = useLocale();
  return (
    <Text role="label" color="foreground">
      {label}
      {required ? (
        <Text role="label" color="destructiveText">
          {' *'}
        </Text>
      ) : (
        <Text role="label" color="mutedForeground">{` (${t('field.optional')})`}</Text>
      )}
    </Text>
  );
}

export function CreateTaskSheet({ visible, onClose, onCreated, testID = 'tasks-create-sheet' }: CreateTaskSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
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

  const today = todayIso();
  const tomorrow = addDaysIso(today, 1);
  const dueIsToday = values.dueDate === today;
  const dueIsTomorrow = values.dueDate === tomorrow;
  const dueIsPicked = !dueIsToday && !dueIsTomorrow;

  return (
    <>
      <SheetModal
        visible={visible}
        onRequestClose={onClose}
        dismissable={!submitting}
        testID={testID}
        scrollable={false}
        maxHeightFraction={0.92}
      >
        <View style={{ flexShrink: 1, gap: tokens.spacing.md }}>
          {/* Fixed header: never scrolls. */}
          <View style={{ gap: tokens.spacing.xs }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: tokens.spacing.sm,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <SheetTitle>{t('tasks.create.title')}</SheetTitle>
              </View>
              <IconButton
                icon="close"
                accessibilityLabel={t('picker.close')}
                variant="ghost"
                size="md"
                disabled={submitting}
                onPress={onClose}
                testID="tasks-create-close"
              />
            </View>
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
          </View>

          {/* Scrolling body. */}
          <KeyboardScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID="tasks-create-body"
          >
            <Text role="caption" color="mutedForeground" testID="tasks-create-legend">
              {t('tasks.create.requiredLegend')}
            </Text>
            <TextField
              label={`${t('tasks.create.name')} *`}
              value={values.name}
              onChangeText={(v) => set('name', v)}
              error={errors.name ? t(errors.name) : undefined}
              maxLength={TASK_NAME_MAX}
              testID="tasks-create-name"
            />

            <View style={{ gap: tokens.spacing.xs }}>
              <FieldHeader label={t('tasks.create.due')} required />
              <ChipGroup accessibilityLabel={t('tasks.create.due')}>
                <Chip
                  label={t('tasks.create.dueToday')}
                  selected={dueIsToday}
                  onPress={() => set('dueDate', today)}
                  testID="tasks-create-due-today"
                />
                <Chip
                  label={t('tasks.create.dueTomorrow')}
                  selected={dueIsTomorrow}
                  onPress={() => set('dueDate', tomorrow)}
                  testID="tasks-create-due-tomorrow"
                />
                <Chip
                  label={dueIsPicked && values.dueDate ? dayLabel(values.dueDate, format) : t('tasks.create.duePick')}
                  selected={dueIsPicked && values.dueDate !== ''}
                  onPress={() => setDateOpen(true)}
                  testID="tasks-create-due"
                />
              </ChipGroup>
              {errors.dueDate ? (
                <Text role="caption" color="destructiveText">
                  {t(errors.dueDate)}
                </Text>
              ) : null}
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <FieldHeader label={t('tasks.create.priority')} required />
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
              <FieldHeader label={t('tasks.create.category')} />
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

            {canReadTeam && team.length > 0 ? (
              <View style={{ gap: tokens.spacing.xs }}>
                <FieldHeader label={t('tasks.create.assignee')} />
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
              <FieldHeader label={t('tasks.create.cows')} />
              {cowNames.length > 0 ? (
                <Text role="label" color="foreground" testID="tasks-create-cows-summary">
                  {cowNames.join(', ')}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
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
              <FieldHeader label={t('tasks.create.repeat')} />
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

            <TextField
              label={t('tasks.create.details')}
              value={values.details}
              onChangeText={(v) => set('details', v)}
              optional
              multiline
              testID="tasks-create-details"
            />
          </KeyboardScrollView>

          {/* Pinned footer: outside the ScrollView, so it never scrolls away (LESSONS 2026-12-16). */}
          <View
            testID="tasks-create-footer"
            style={{
              flexDirection: 'row',
              gap: tokens.spacing.sm,
              paddingTop: tokens.spacing.sm,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            <View style={{ flex: 1 }}>
              <Button
                label={t('common.cancel')}
                variant="secondary"
                size="lg"
                disabled={submitting}
                onPress={onClose}
                testID="tasks-create-cancel"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label={t('tasks.create.save')}
                variant="primary"
                size="lg"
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
