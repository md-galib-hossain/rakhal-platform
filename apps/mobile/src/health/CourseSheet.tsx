/**
 * One course: the steps that are late or due today, each with its animals and "Record all"; the other days stay
 * collapsed. Recording a whole day is one call (`POST /health/rounds/:key/record`): online only, safe to send again,
 * and it says what failed and what is still due. Cancel course reverses the doses and asks first.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutAnimation, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import type { StatusTone } from '../components/display/status-style.ts';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { useReduceMotion } from '../components/internal/useReduceMotion.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useOffline, useWriteError } from './action-common.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { isDue, isOpen, parseGrid, parseRecordOutcome, type Cell, type CellState, type Column, type Grid, type RecordOutcome, type Row } from './rounds-model.ts';
import { StepSheet, type StepTarget } from './StepSheet.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';

const TONES: Record<CellState, StatusTone> = {
  done: 'success',
  skipped: 'neutral',
  inactive: 'neutral',
  overdue: 'destructive',
  today: 'warning',
  upcoming: 'info',
};

export interface CourseSheetProps {
  roundKey: string | null;
  onClose: () => void;
  onChanged: () => void;
  onNotice: (message: string) => void;
}

export function CourseSheet({ roundKey, onClose, onChanged, onNotice }: CourseSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens, colors } = useTheme();
  const { client, permissions } = useAuth();
  const offline = useOffline();
  const writeError = useWriteError();
  const reduceMotion = useReduceMotion();

  const [grid, setGrid] = useState<Grid | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<RecordOutcome | null>(null);
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  const [step, setStep] = useState<StepTarget | null>(null);
  const [column, setColumn] = useState<Column | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const seq = useRef(0);
  const working = useRef(false);

  const canRecord = can(permissions, 'healthcare.log-treatment');
  const canManage = can(permissions, 'healthcare.update');
  const base = roundKey === null ? '' : `/health/rounds/${encodeURIComponent(roundKey)}`;

  const load = useCallback(
    async (cursor: string | null) => {
      const run = (seq.current += 1);
      setFailed(false);
      try {
        const res = await client.get<unknown>(`${base}/grid`, { query: { limit: 50, ...(cursor ? { cursor } : {}) } });
        if (run !== seq.current) return;
        const next = parseGrid(res.data, res.meta);
        setGrid((prev) => (cursor && prev ? { ...next, rows: [...prev.rows, ...next.rows] } : next));
      } catch {
        if (run === seq.current) setFailed(true);
      }
    },
    [client, base],
  );

  useEffect(() => {
    setGrid(null);
    setError(null);
    setOutcome(null);
    setExpanded([]);
    setStep(null);
    setColumn(null);
    setCancelling(false);
    if (roundKey !== null) void load(null);
  }, [roundKey, load]);

  const reload = () => {
    void load(null);
    onChanged();
  };

  const toggle = (key: string) => {
    if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  };

  const recordColumn = async (col: Column) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    setOutcome(null);
    try {
      const res = await client.post<unknown>(`${base}/record`, { columnKey: col.key });
      const result = parseRecordOutcome(res.data);
      if (result.failed.length === 0 && result.remaining === 0) onNotice(t('health.round.recorded', { count: format.numberSafe(result.recorded) }));
      else setOutcome(result);
    } catch (e) {
      setError(writeError(e));
    } finally {
      working.current = false;
      setBusy(false);
      setColumn(null);
      reload();
    }
  };

  const cancelCourse = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      await client.post(`${base}/cancel`, {});
      onNotice(t('health.round.cancelled'));
      onChanged();
      onClose();
    } catch (e) {
      setError(writeError(e));
    } finally {
      working.current = false;
      setBusy(false);
      setCancelling(false);
    }
  };

  const name = (row: Row) => row.cattle.name || row.cattle.tag;
  const columnTitle = (col: Column) => (col.day === null ? col.title : t('health.course.day', { day: format.numberSafe(col.day), title: col.title }));

  const animal = (row: Row, col: Column, cell: Cell) => {
    const state = t(`health.round.state.${cell.state}`);
    const date = format.dateSafe(Date.parse(cell.dueDate));
    const actionable = isOpen(cell.state) && ((isDue(cell.state) && canRecord) || canManage);
    const content = (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.sm }}>
        <View style={{ flexGrow: 1, flexShrink: 1 }}>
          <Text role="label">{name(row)}</Text>
          <Text role="caption" color="mutedForeground">
            {date}
          </Text>
        </View>
        <StatusBadge tone={TONES[cell.state]} label={state} singleLine />
      </View>
    );
    const style = {
      minHeight: tokens.touchTarget.min,
      justifyContent: 'center' as const,
      padding: tokens.spacing.sm,
      borderWidth: 1,
      borderColor: actionable ? colors.inputBorder : colors.border,
      borderRadius: tokens.radius.md,
    };
    return actionable ? (
      <PressableSurface
        key={row.key}
        accessibilityRole="button"
        accessibilityLabel={`${name(row)}, ${col.title}, ${date}, ${state}`}
        pressedStyle="overlay"
        disabled={busy}
        onPress={() => setStep({ planId: grid?.round.planId ?? null, cell, animal: name(row) })}
        testID={`health-step-${cell.taskId}`}
        style={style}
      >
        {content}
      </PressableSurface>
    ) : (
      <View key={row.key} accessible testID={`health-cell-${cell.taskId}`} style={style}>
        {content}
      </View>
    );
  };

  const due = grid?.columns.filter((col) => col.dueCount > 0) ?? [];
  const other = grid?.columns.filter((col) => col.dueCount === 0) ?? [];
  const failedName = (cattleId: string) => {
    const row = grid?.rows.find((r) => r.cattle.id === cattleId);
    return row ? name(row) : null;
  };

  return (
    <>
      <HealthSheetFrame
        visible={roundKey !== null}
        title={grid?.round.planName ?? t('health.course.title')}
        onClose={onClose}
        busy={busy}
        // A failed next page or reload keeps the rows on screen, so it is said in the header.
        error={error ?? (failed && grid ? t('health.loadMoreFailed') : null)}
        notice={offline ? t('health.action.offline') : null}
        testID="health-round"
      >
        {failed && !grid ? (
          <ErrorState kind="generic" onRetry={() => void load(null)} testID="health-round-load-error" />
        ) : !grid ? (
          <View testID="health-round-loading">
          <SkeletonList rows={5} />
        </View>
        ) : (
          <>
            {outcome ? (
              <View
                accessibilityLiveRegion="polite"
                testID="health-round-outcome"
                style={{ gap: tokens.spacing.xs, padding: tokens.spacing.sm, borderWidth: 1, borderColor: colors.warningText, borderRadius: tokens.radius.md }}
              >
                <Text role="label" color="warningText">
                  {t('health.course.result', { recorded: format.numberSafe(outcome.recorded), remaining: format.numberSafe(outcome.remaining) })}
                </Text>
                {outcome.failed.map((f, i) => (
                  <Text key={`${f.cattleId}-${i}`} role="caption">
                    {[failedName(f.cattleId), f.message].filter(Boolean).join(': ')}
                  </Text>
                ))}
              </View>
            ) : null}
            {due.map((col) => (
              <View key={col.key} style={{ gap: tokens.spacing.sm }} testID={`health-round-due-${col.key}`}>
                <Text role="label" weight="semibold" accessibilityRole="header">
                  {columnTitle(col)}
                </Text>
                {canRecord ? (
                  <Button
                    label={t('health.round.recordAll', { count: format.numberSafe(col.dueCount) })}
                    variant="secondary"
                    disabled={busy || offline}
                    onPress={() => setColumn(col)}
                    testID={`health-round-column-${col.key}`}
                  />
                ) : null}
                {grid.rows.map((row) => {
                  const cell = row.cells[col.key];
                  return cell && isDue(cell.state) ? animal(row, col, cell) : null;
                })}
              </View>
            ))}
            {other.map((col) => {
              const open = expanded.includes(col.key);
              return (
                <View key={col.key} style={{ gap: tokens.spacing.sm }}>
                  <PressableSurface
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={columnTitle(col)}
                    pressedStyle="overlay"
                    onPress={() => toggle(col.key)}
                    testID={`health-round-day-${col.key}`}
                    style={{ minHeight: tokens.touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}
                  >
                    <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
                      <Glyph name="chevronRight" size={16} color="mutedForeground" />
                    </View>
                    <Text role="label" style={{ flex: 1 }}>
                      {columnTitle(col)}
                    </Text>
                  </PressableSurface>
                  {open
                    ? grid.rows.map((row) => {
                        const cell = row.cells[col.key];
                        return cell ? animal(row, col, cell) : null;
                      })
                    : null}
                </View>
              );
            })}
            {grid.nextCursor ? (
              <Button label={t('health.round.more')} variant="secondary" onPress={() => void load(grid.nextCursor)} testID="health-round-more" />
            ) : null}
            {canManage && !grid.round.finished ? (
              <Button label={t('health.round.cancel')} variant="secondary" disabled={busy || offline} onPress={() => setCancelling(true)} testID="health-round-cancel" />
            ) : null}
          </>
        )}
      </HealthSheetFrame>
      <StepSheet
        target={step}
        canRecord={canRecord}
        canManage={canManage}
        onClose={() => setStep(null)}
        onDone={(message) => {
          setStep(null);
          setOutcome(null);
          onNotice(message);
          reload();
        }}
      />
      <ConfirmSheet
        visible={column !== null}
        title={t('health.round.confirmAllTitle', { count: format.numberSafe(column?.dueCount ?? 0) })}
        message={column?.title}
        confirmLabel={t('health.round.record')}
        loading={busy}
        onConfirm={() => column && void recordColumn(column)}
        onCancel={() => setColumn(null)}
      />
      <ConfirmSheet
        visible={cancelling}
        title={t('health.round.cancelTitle')}
        message={t('health.round.cancelMessage', { count: format.numberSafe(grid?.round.animals ?? 0) })}
        confirmLabel={t('health.round.cancel')}
        tone="destructive"
        loading={busy}
        onConfirm={() => void cancelCourse()}
        onCancel={() => setCancelling(false)}
      />
    </>
  );
}
