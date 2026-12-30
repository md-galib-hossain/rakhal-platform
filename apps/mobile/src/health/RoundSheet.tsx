/** One round (T4-S3): per animal, its steps. Record due steps one by one or a whole column; cancel the round. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import type { StatusTone } from '../components/display/status-style.ts';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useOffline, useWriteError } from './action-common.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { isDue, isOpen, parseGrid, type Cell, type CellState, type Column, type Grid, type Row } from './rounds-model.ts';
import { StepSheet, type StepTarget } from './StepSheet.tsx';
import { useRecordSteps } from './useRecordSteps.ts';

const TONES: Record<CellState, StatusTone> = {
  done: 'success',
  skipped: 'neutral',
  inactive: 'neutral',
  overdue: 'destructive',
  today: 'warning',
  upcoming: 'info',
};

export interface RoundSheetProps {
  roundKey: string | null;
  onClose: () => void;
  onChanged: () => void;
  onNotice: (message: string) => void;
}

export function RoundSheet({ roundKey, onClose, onChanged, onNotice }: RoundSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens, colors } = useTheme();
  const { client, permissions } = useAuth();
  const offline = useOffline();
  const writeError = useWriteError();
  const record = useRecordSteps();

  const [grid, setGrid] = useState<Grid | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    setStep(null);
    setColumn(null);
    setCancelling(false);
    if (roundKey !== null) void load(null);
  }, [roundKey, load]);

  const reload = () => {
    void load(null);
    onChanged();
  };

  /** Due cells of one column among the animals loaded so far. */
  const dueIn = (col: Column): Cell[] =>
    (grid?.rows ?? []).flatMap((row) => {
      const cell = row.cells[col.key];
      return cell && isDue(cell.state) ? [cell] : [];
    });

  const recordColumn = async (col: Column) => {
    if (!grid || working.current) return;
    working.current = true;
    setBusy(true);
    setError(null);
    const result = await record(grid.round.planId, dueIn(col).map((c) => c.taskId));
    working.current = false;
    setBusy(false);
    setColumn(null);
    if (result.error === undefined) onNotice(t('health.round.recorded', { count: format.numberSafe(result.done) }));
    else setError(t('health.round.partly', { done: format.numberSafe(result.done), total: format.numberSafe(result.total), reason: writeError(result.error) }));
    reload();
  };

  const cancelRound = async () => {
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

  return (
    <>
      <HealthSheetFrame
        visible={roundKey !== null}
        title={grid?.round.planName ?? t('health.rounds.title')}
        onClose={onClose}
        busy={busy}
        // A failed next page or reload keeps the rows on screen, so it is said in the header.
        error={error ?? (failed && grid ? t('health.loadMoreFailed') : null)}
        notice={offline ? t('health.action.offline') : null}
        testID="health-round"
      >
        {failed && !grid ? (
          <ErrorState kind="generic" onRetry={() => void load(null)} testID="health-round-error" />
        ) : !grid ? (
          <ActivityIndicator color={colors.primary} testID="health-round-loading" />
        ) : (
          <>
            {canRecord
              ? grid.columns.map((col) => {
                  const due = dueIn(col).length;
                  return due > 1 ? (
                    <Button
                      key={col.key}
                      label={t('health.round.recordAll', { count: format.numberSafe(due), step: col.title })}
                      variant="secondary"
                      disabled={busy || offline}
                      onPress={() => setColumn(col)}
                      testID={`health-round-column-${col.key}`}
                    />
                  ) : null;
                })
              : null}
            {grid.rows.map((row) => (
              <Card key={row.key}>
                <View style={{ gap: tokens.spacing.sm }}>
                  <Text role="label">{name(row)}</Text>
                  {grid.columns.map((col) => {
                    const cell = row.cells[col.key];
                    if (!cell) return null;
                    const state = t(`health.round.state.${cell.state}`);
                    const date = format.dateSafe(Date.parse(cell.dueDate));
                    const actionable = isOpen(cell.state) && ((isDue(cell.state) && canRecord) || canManage);
                    const body = (
                      <View style={{ gap: tokens.spacing.xs, minHeight: tokens.touchTarget.min, justifyContent: 'center' }}>
                        <Text role="label">{col.title}</Text>
                        <Text role="caption" color="mutedForeground">
                          {date}
                        </Text>
                        <StatusBadge tone={TONES[cell.state]} label={state} singleLine />
                      </View>
                    );
                    return actionable ? (
                      <PressableSurface
                        key={col.key}
                        accessibilityRole="button"
                        accessibilityLabel={`${name(row)}, ${col.title}, ${date}, ${state}`}
                        pressedStyle="overlay"
                        disabled={busy}
                        onPress={() => setStep({ planId: grid.round.planId, cell, animal: name(row) })}
                        testID={`health-step-${cell.taskId}`}
                        style={{ borderWidth: 1, borderColor: colors.inputBorder, borderRadius: tokens.radius.md, padding: tokens.spacing.sm }}
                      >
                        {body}
                      </PressableSurface>
                    ) : (
                      <View key={col.key} style={{ padding: tokens.spacing.sm }}>
                        {body}
                      </View>
                    );
                  })}
                </View>
              </Card>
            ))}
            {grid.nextCursor ? (
              <Button label={t('health.round.more')} variant="secondary" onPress={() => void load(grid.nextCursor)} testID="health-round-more" />
            ) : null}
            {canManage && !grid.round.finished ? (
              <Button
                label={t('health.round.cancel')}
                variant="destructive"
                disabled={busy || offline}
                onPress={() => setCancelling(true)}
                testID="health-round-cancel"
              />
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
          onNotice(message);
          reload();
        }}
      />
      <ConfirmSheet
        visible={column !== null}
        title={t('health.round.confirmAllTitle', { count: format.numberSafe(column ? dueIn(column).length : 0) })}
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
        onConfirm={() => void cancelRound()}
        onCancel={() => setCancelling(false)}
      />
    </>
  );
}
