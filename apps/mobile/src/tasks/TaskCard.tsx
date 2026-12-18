/**
 * TaskCard (WP12, T2): one row of the Tasks hub, the phone version of the web `TaskCard`. One line per question:
 * WHAT (title + category/reference), STATUS and PRIORITY (badges, text + colour), WHEN (due, destructive when
 * overdue), WHICH ANIMAL, WHO (assignee). The left stripe repeats the priority colour, but the word is always shown
 * too (colour is never the only signal). Closed tasks are muted and struck through. The whole card is the button.
 * ADR-007: a 1px border on a `card` fill, no shadow.
 */
import { View } from 'react-native';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { CalendarClockIcon } from '../cattle/CattleIcons.tsx';
import {
  cleanTaskDetails,
  userInitials,
  type CowTaskItem,
  type TaskPriority,
} from '../cattle/cattle-detail-model.ts';
import {
  TASK_CATEGORY_KEY,
  TASK_PRIORITY_KEY,
  TASK_STATUS_KEY,
  formatTaskDueLabel,
  taskStatusTone,
} from '../cattle/workspace/TaskDetailSheet.tsx';
import { taskCowSummary } from './tasks-model.ts';

export interface TaskCardProps {
  task: CowTaskItem;
  onOpen: (task: CowTaskItem) => void;
  testID?: string;
}

const PRIORITY_TONE = { HIGH: 'destructive', MEDIUM: 'warning', LOW: 'neutral' } as const;

export function TaskCard({ task, onOpen, testID }: TaskCardProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();

  const closed = task.displayStatus === 'completed' || task.displayStatus === 'cancelled';
  const due = formatTaskDueLabel(task, t, format);
  const cow = taskCowSummary(task);
  const details = cleanTaskDetails(task.details);
  const stripe: Record<TaskPriority, string> = {
    HIGH: colors.destructive,
    MEDIUM: colors.warning,
    LOW: colors.primary,
  };
  const showStatus = task.displayStatus !== 'pending';
  const lateNow = due.isOverdue && !closed;

  const label = [
    task.name,
    t(TASK_STATUS_KEY[task.displayStatus]),
    t(TASK_PRIORITY_KEY[task.priority]),
    due.combined,
    cow,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      pressedStyle="overlay"
      onPress={() => onOpen(task)}
      testID={testID ?? `task-card-${task.id}`}
      style={{
        flexDirection: 'row',
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.lg,
        overflow: 'hidden',
        opacity: closed ? 0.75 : 1,
      }}
    >
      <View style={{ width: 5, backgroundColor: stripe[task.priority] }} />
      <View style={{ flex: 1, minWidth: 0, padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
        <View style={{ gap: 2 }}>
          <Text role="caption" color="mutedForeground">
            {task.reference
              ? `${t(TASK_CATEGORY_KEY[task.category])} · ${task.reference}`
              : t(TASK_CATEGORY_KEY[task.category])}
          </Text>
          <Text
            role="body"
            weight="semibold"
            color="foreground"
            style={closed ? { textDecorationLine: 'line-through' } : undefined}
            testID={`task-card-title-${task.id}`}
          >
            {task.name}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
          {showStatus ? (
            <StatusBadge tone={taskStatusTone(task.displayStatus)} label={t(TASK_STATUS_KEY[task.displayStatus])} />
          ) : null}
          <StatusBadge tone={PRIORITY_TONE[task.priority]} label={t(TASK_PRIORITY_KEY[task.priority])} />
          {task.recurring ? <StatusBadge tone="info" label={t('tasks.card.repeats')} /> : null}
        </View>

        {details ? (
          <Text role="label" color="mutedForeground" numberOfLines={2}>
            {details}
          </Text>
        ) : null}

        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingTop: tokens.spacing.sm,
            gap: tokens.spacing.xs,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.spacing.xs }}>
            <View style={{ paddingTop: 2 }}>
              <CalendarClockIcon size={15} color={lateNow ? colors.destructiveText : colors.mutedForeground} />
            </View>
            <Text
              role="label"
              weight="semibold"
              color={lateNow ? 'destructiveText' : 'foreground'}
              style={{ flex: 1 }}
              testID={`task-card-due-${task.id}`}
            >
              {due.combined}
            </Text>
          </View>
          {cow ? (
            <Text role="label" color="foreground" testID={`task-card-cow-${task.id}`}>
              {cow}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
            {task.assignedTo ? (
              <>
                <View
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: tokens.radius.full,
                    backgroundColor: colors.successTint,
                    borderWidth: 1,
                    borderColor: colors.primaryEdge,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text role="caption" color="foreground" style={{ fontSize: 10, fontWeight: '700' }}>
                    {userInitials(task.assignedTo.name)}
                  </Text>
                </View>
                <Text role="label" color="foreground" style={{ flex: 1 }}>
                  {task.assignedTo.name}
                </Text>
              </>
            ) : (
              <Text role="label" color="mutedForeground">
                {t('cattle.workspace.tasks.unassigned')}
              </Text>
            )}
          </View>
        </View>
      </View>
    </PressableSurface>
  );
}
