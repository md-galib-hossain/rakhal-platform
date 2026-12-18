/**
 * Tasks filter sheet (WP12, T2): due date preset, category and priority, in the same anatomy as the Milk and
 * Inventory filter sheets (draft state, count badge, Reset + Apply). The tab (My / Overdue / ...) and the search box
 * live on the screen, not here. ADR-007: no shadows, 1px borders and token fills only.
 */
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { TASK_CATEGORY_KEY, TASK_PRIORITY_KEY } from '../cattle/workspace/TaskDetailSheet.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  EMPTY_TASK_FILTERS,
  TASK_CATEGORIES,
  TASK_DATE_PRESETS,
  TASK_PRIORITIES,
  activeTaskFilterCount,
  parseIsoDay,
  type TaskFilters,
} from './tasks-model.ts';

export interface TaskFilterSheetProps {
  visible: boolean;
  filters: TaskFilters;
  onApply: (filters: TaskFilters) => void;
  onClose: () => void;
  testID?: string;
}

export function TaskFilterSheet({ visible, filters, onApply, onClose, testID = 'tasks-filter-sheet' }: TaskFilterSheetProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const [dateOpen, setDateOpen] = useState(false);
  const [draft, setDraft] = useState<TaskFilters>(filters);

  useEffect(() => {
    if (visible) setDraft(filters);
  }, [visible, filters]);

  const count = activeTaskFilterCount(draft);

  const customLabel = (() => {
    const from = parseIsoDay(draft.customFrom);
    if (!from) return t('tasks.date.custom');
    const to = parseIsoDay(draft.customTo);
    return to && to.getTime() !== from.getTime() ? `${format.dateSafe(from)} – ${format.dateSafe(to)}` : format.dateSafe(from);
  })();

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} testID={testID} scrollable={false} maxHeightFraction={0.9}>
        <View style={{ flexShrink: 1, gap: tokens.spacing.sm }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingBottom: tokens.spacing.sm,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
              marginBottom: tokens.spacing.xs,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.xs,
                flexShrink: 1,
              }}
            >
              <SheetTitle>{t('tasks.filter.title')}</SheetTitle>
              {count > 0 ? (
                <View
                  style={{
                    backgroundColor: colors.successTint,
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    borderRadius: tokens.radius.full,
                    borderWidth: 1,
                    borderColor: colors.primaryEdge,
                  }}
                >
                  <Text role="caption" color="foreground" style={{ fontWeight: '700', fontSize: 12 }}>
                    {String(count)}
                  </Text>
                </View>
              ) : null}
            </View>
            <IconButton
              icon="close"
              accessibilityLabel={t('picker.close')}
              variant="ghost"
              size="md"
              onPress={onClose}
              testID="tasks-filter-close"
            />
          </View>

          <ScrollView
            style={{ flexShrink: 1 }}
            testID="tasks-filter-body"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: tokens.spacing.lg, paddingBottom: tokens.spacing.lg }}
          >
            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('tasks.filter.due')}
              </Text>
              <ChipGroup accessibilityLabel={t('tasks.filter.due')}>
                {TASK_DATE_PRESETS.map((p) => (
                  <Chip
                    key={p.key}
                    label={t(p.labelKey)}
                    selected={draft.datePreset === p.key}
                    onPress={() => setDraft((d) => ({ ...d, datePreset: p.key }))}
                    testID={`tasks-filter-date-${p.key}`}
                  />
                ))}
                <Chip
                  label={customLabel}
                  selected={draft.datePreset === 'custom' && draft.customFrom !== null}
                  onPress={() => setDateOpen(true)}
                  testID="tasks-filter-date-custom"
                />
              </ChipGroup>
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('tasks.filter.category')}
              </Text>
              <ChipGroup accessibilityLabel={t('tasks.filter.category')}>
                <Chip
                  label={t('tasks.filter.anyCategory')}
                  selected={draft.category === null}
                  onPress={() => setDraft((d) => ({ ...d, category: null }))}
                  testID="tasks-filter-category-all"
                />
                {TASK_CATEGORIES.map((c) => (
                  <Chip
                    key={c}
                    label={t(TASK_CATEGORY_KEY[c])}
                    selected={draft.category === c}
                    onPress={() => setDraft((d) => ({ ...d, category: c }))}
                    testID={`tasks-filter-category-${c}`}
                  />
                ))}
              </ChipGroup>
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('tasks.filter.priority')}
              </Text>
              <ChipGroup accessibilityLabel={t('tasks.filter.priority')}>
                <Chip
                  label={t('tasks.filter.anyPriority')}
                  selected={draft.priority === null}
                  onPress={() => setDraft((d) => ({ ...d, priority: null }))}
                  testID="tasks-filter-priority-all"
                />
                {TASK_PRIORITIES.map((p) => (
                  <Chip
                    key={p}
                    label={t(TASK_PRIORITY_KEY[p])}
                    selected={draft.priority === p}
                    onPress={() => setDraft((d) => ({ ...d, priority: p }))}
                    testID={`tasks-filter-priority-${p}`}
                  />
                ))}
              </ChipGroup>
            </View>
          </ScrollView>

          {/* Pinned footer: outside the ScrollView (LESSONS 2026-12-16). */}
          <View
            testID="tasks-filter-footer"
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
                label={t('tasks.filter.reset')}
                variant="secondary"
                size="lg"
                onPress={() => {
                  setDraft(EMPTY_TASK_FILTERS);
                  onApply(EMPTY_TASK_FILTERS);
                  onClose();
                }}
                testID="tasks-filter-reset"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label={t('tasks.filter.apply')}
                variant="primary"
                size="lg"
                onPress={() => {
                  onApply(draft);
                  onClose();
                }}
                testID="tasks-filter-apply"
              />
            </View>
          </View>
        </View>
      </SheetModal>
      <DatePickerSheet
        visible={dateOpen}
        mode="range"
        range={{ startDate: draft.customFrom, endDate: draft.customTo }}
        title={t('tasks.filter.due')}
        onClose={() => setDateOpen(false)}
        onConfirmRange={({ startDate, endDate }) => {
          if (startDate) {
            const from = startDate.slice(0, 10);
            const to = endDate ? endDate.slice(0, 10) : null;
            setDraft((d) => ({ ...d, datePreset: 'custom', customFrom: from, customTo: to && to !== from ? to : null }));
          }
          setDateOpen(false);
        }}
        testID="tasks-filter-date-sheet"
      />
    </>
  );
}
