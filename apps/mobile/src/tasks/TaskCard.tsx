/**
 * TaskCard (WP12, T2): one compact row of the Tasks hub. Answers three questions at a glance: WHAT to do (title, with
 * the animal and category underneath), WHEN (relative due text, destructive when late) and the STATE (a round mark that
 * has its own glyph per state, so colour is never the only signal). Only a HIGH priority is flagged with a badge: most
 * rows carry none, which keeps the list quiet. Reference, details, assignee name and repeat live in the detail sheet
 * (the reference is still searchable). The whole row is the button. ADR-007: 1px border on a `card` fill, no shadow.
 * At font scale >= 1.3 the right column drops under the meta line so nothing is cut.
 */
import { memo } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CalendarClockIcon } from '../cattle/CattleIcons.tsx';
import { userInitials, type CowTaskItem, type TaskDisplayStatus } from '../cattle/cattle-detail-model.ts';
import {
  TASK_CATEGORY_KEY,
  TASK_PRIORITY_KEY,
  TASK_STATUS_KEY,
  formatTaskDueLabel,
  taskStatusTone,
} from '../cattle/workspace/TaskDetailSheet.tsx';
import { taskCowShort, taskCowSummary } from './tasks-model.ts';

export interface TaskCardProps {
  task: CowTaskItem;
  onOpen: (task: CowTaskItem) => void;
  /** Done tab: show the date, not "in 3d" (the group header already gives the day). */
  closedView?: boolean;
  testID?: string;
}

const MARK_SIZE = 36;

function StatusMark({ status }: { status: TaskDisplayStatus }) {
  const { colors } = useTheme();
  const look = (() => {
    switch (status) {
      case 'overdue':
        return {
          fill: colors.destructiveTint,
          border: colors.destructive,
          glyph: 'exclamation' as const,
          glyphColor: 'destructiveText' as const,
        };
      case 'in_progress':
        return {
          fill: colors.infoTint,
          border: colors.info,
          glyph: 'dot' as const,
          glyphColor: 'infoText' as const,
        };
      case 'blocked':
        return {
          fill: colors.warningTint,
          border: colors.warningEdge,
          glyph: 'info' as const,
          glyphColor: 'warningText' as const,
        };
      case 'completed':
        return {
          fill: colors.successTint,
          border: colors.primaryEdge,
          glyph: 'check' as const,
          glyphColor: 'primary' as const,
        };
      case 'cancelled':
        return {
          fill: colors.muted,
          border: colors.border,
          glyph: 'close' as const,
          glyphColor: 'mutedForeground' as const,
        };
      default:
        return {
          fill: colors.card,
          border: colors.mutedForeground,
          glyph: null,
          glyphColor: 'mutedForeground' as const,
        };
    }
  })();
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{
        width: MARK_SIZE,
        height: MARK_SIZE,
        borderRadius: MARK_SIZE / 2,
        borderWidth: status === 'pending' ? 2 : 1,
        borderColor: look.border,
        backgroundColor: look.fill,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {look.glyph ? <Glyph name={look.glyph} size={16} color={look.glyphColor} /> : null}
    </View>
  );
}

function TaskCardBase({ task, onOpen, closedView = false, testID }: TaskCardProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3;

  const closed = task.displayStatus === 'completed' || task.displayStatus === 'cancelled';
  const due = formatTaskDueLabel(task, t, format);
  const cow = taskCowSummary(task);
  const lateNow = due.isOverdue && !closed;
  const meta = [taskCowShort(task), t(TASK_CATEGORY_KEY[task.category])].filter(Boolean).join(' · ');
  const dueText = closedView ? due.dateText : due.relativeText || due.dateText;
  const showState = task.displayStatus === 'blocked' || task.displayStatus === 'in_progress';
  const showAssignee = task.assignedTo !== null;

  const label = [
    task.name,
    t(TASK_STATUS_KEY[task.displayStatus]),
    task.priority === 'HIGH' ? t(TASK_PRIORITY_KEY.HIGH) : null,
    due.combined,
    cow,
    task.assignedTo?.name ?? null,
  ]
    .filter(Boolean)
    .join(', ');

  // WHEN sits on the meta line (icon + relative text, then animal and category) so the title keeps the full width.
  const whenAndWhat = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 6 }}>
      {dueText ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {lateNow ? <CalendarClockIcon size={14} color={colors.destructiveText} /> : null}
          <Text
            role="label"
            weight="semibold"
            color={lateNow ? 'destructiveText' : closed ? 'mutedForeground' : 'foreground'}
            testID={`task-card-due-${task.id}`}
          >
            {dueText}
          </Text>
        </View>
      ) : null}
      {meta ? (
        <Text role="caption" color="mutedForeground" testID={`task-card-cow-${task.id}`}>
          {dueText ? `· ${meta}` : meta}
        </Text>
      ) : null}
    </View>
  );

  const badges =
    (task.priority === 'HIGH' && !closed) || showState ? (
      <View style={{ alignItems: stacked ? 'flex-start' : 'flex-end', gap: 4, flexShrink: 0 }}>
        {task.priority === 'HIGH' && !closed ? <StatusBadge tone="destructive" label={t(TASK_PRIORITY_KEY.HIGH)} singleLine /> : null}
        {showState ? (
          <StatusBadge tone={taskStatusTone(task.displayStatus)} label={t(TASK_STATUS_KEY[task.displayStatus])} singleLine />
        ) : null}
      </View>
    ) : null;

  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      pressedStyle="overlay"
      onPress={() => onOpen(task)}
      testID={testID ?? `task-card-${task.id}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.sm,
        minHeight: 64,
        paddingVertical: tokens.spacing.sm,
        paddingHorizontal: tokens.spacing.md,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.md,
      }}
    >
      <StatusMark status={task.displayStatus} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          role="body"
          weight="semibold"
          color={closed ? 'mutedForeground' : 'foreground'}
          numberOfLines={3}
          style={closed ? { textDecorationLine: 'line-through' } : undefined}
          testID={`task-card-title-${task.id}`}
        >
          {task.name}
        </Text>
        {whenAndWhat}
        {stacked ? badges : null}
      </View>
      {stacked ? null : badges}
      {showAssignee && !stacked ? (
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 28,
            height: 28,
            borderRadius: 14,
            backgroundColor: colors.successTint,
            borderWidth: 1,
            borderColor: colors.primaryEdge,
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Text role="caption" color="foreground" style={{ fontSize: 11, fontWeight: '700' }}>
            {userInitials(task.assignedTo!.name)}
          </Text>
        </View>
      ) : null}
    </PressableSurface>
  );
}

export const TaskCard = memo(TaskCardBase);
