/**
 * Reports (T-20261229-galib-06): one finished month at a time. A sticky row (older, month, newer, PDF) with the soft fog
 * under it, then the report. Reads need `reports.read`; preparing and updating need `reports.create` and the plan
 * feature `reports.generate` (the server is the real gate). Online only: nothing is queued (ADR-006 section 2).
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { formatMonthYearHeader } from '../components/picker/calendar-utils.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useLoaded } from '../sales/useSales.ts';
import { MonthSheet } from './MonthSheet.tsx';
import { ReportBody } from './ReportDocument.tsx';
import { ChevronIcon, DownloadIcon } from './ReportIcons.tsx';
import { shareReportPdf } from './report-pdf.ts';
import { failureLabel, isPending, makeErrorKey, parseMonths, parseReport, type ReportSummary } from './reports-model.ts';
import { useReport, useScreenFocused } from './useReports.ts';

const FOG_HEIGHT = 16;
const NO_QUERY = {};
const FEATURE = 'reports.generate';

const parseFeatures = (raw: unknown): string[] | null => {
  const features = (raw as { features?: unknown } | null)?.features;
  return Array.isArray(features) ? features.filter((f): f is string => typeof f === 'string') : null;
};

export function ReportsScreen() {
  return (
    <PermissionGate permission="reports.read">
      <ReportsContent />
    </PermissionGate>
  );
}

function Message({ title, body, children, testID }: { title: string; body?: string; children?: ReactNode; testID: string }) {
  const { tokens } = useTheme();
  return (
    <View testID={testID} style={{ alignItems: 'center', gap: tokens.spacing.sm, paddingVertical: tokens.spacing.xxl, paddingHorizontal: tokens.spacing.md }}>
      <Text role="title" color="foreground" accessibilityRole="header" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text role="body" color="mutedForeground" style={{ textAlign: 'center' }}>
          {body}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

function ReportsContent() {
  const { t, locale, digits } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const toast = useToast();
  const { permissions, client, farmId } = useAuth();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const canCreate = can(permissions, 'reports.create');

  const months = useLoaded('/reports/months', NO_QUERY, parseMonths, true, farmId);
  const subscription = useLoaded('/subscription', NO_QUERY, parseFeatures, canCreate, farmId);
  // Unknown (still loading, or no access to the subscription) never blocks: the server decides.
  const planBlocked = subscription.data !== null && !subscription.data.includes(FEATURE);

  const [month, setMonth] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  /** A report just asked for, shown only until the month list is read again: from then on the server's list decides. */
  const [made, setMade] = useState<{ month: string; report: ReportSummary; list: unknown; rebuild: boolean } | null>(null);
  const listRef = useRef(months.data);
  listRef.current = months.data;
  const [making, setMaking] = useState(false);
  const [makeError, setMakeError] = useState<unknown>(null);
  const [sharing, setSharing] = useState(false);
  /** The month whose rebuild failed: the screen goes back to the earlier report, so it has to say why. */
  const [updateFailed, setUpdateFailed] = useState<string | null>(null);
  const busy = useRef(false);

  const items = months.data ?? [];
  const index = Math.max(0, items.findIndex((m) => m.month === month));
  const selected = items[index] ?? null;
  const summary = selected ? (made?.month === selected.month && made.list === months.data ? made.report : selected.report) : null;

  const focused = useScreenFocused();
  const report = useReport(summary?.id ?? null, focused);
  const detail = report.detail;
  const status = detail?.status ?? summary?.status;

  const refreshMonths = months.refresh;
  // Preparation finished: the month list decides which report now stands for this month.
  useEffect(() => {
    if (summary && isPending(summary.status) && detail && !isPending(detail.status)) refreshMonths();
  }, [summary, detail, refreshMonths]);

  useEffect(() => {
    if (made?.rebuild && detail?.id === made.report.id && detail.status === 'FAILED') setUpdateFailed(made.month);
  }, [made, detail]);

  // Coming back to the (still mounted) tab asks only for the list; finished reports are not read again.
  const seen = useRef(false);
  const refreshRef = useRef(refreshMonths);
  refreshRef.current = refreshMonths;
  useFocusEffect(
    useCallback(() => {
      if (seen.current) refreshRef.current();
      seen.current = true;
    }, []),
  );

  useEffect(() => {
    setMakeError(null);
    setUpdateFailed(null);
  }, [selected?.month]);
  useEffect(() => {
    setMonth(null);
    setMade(null);
    setUpdateFailed(null);
  }, [farmId]);

  const label = useCallback(
    (value: string) => formatMonthYearHeader(Number(value.slice(0, 4)), Number(value.slice(5, 7)), locale, digits),
    [locale, digits],
  );

  const make = async (refresh: boolean) => {
    if (!selected || busy.current) return;
    busy.current = true;
    setMaking(true);
    setMakeError(null);
    setUpdateFailed(null);
    const target = selected.month;
    try {
      const res = await client.post<{ report?: unknown }>('/reports/monthly', refresh ? { month: target, refresh } : { month: target });
      const next = parseReport(res.data.report);
      if (!next) throw new Error('bad payload');
      // A retried report keeps its id: read it again instead of the kept "failed" answer.
      setMade({ month: target, report: next, list: listRef.current, rebuild: refresh });
      if (next.id === summary?.id) report.reload();
    } catch (error) {
      setMakeError(error);
      refreshMonths();
    } finally {
      busy.current = false;
      setMaking(false);
    }
  };

  const share = async () => {
    if (!detail || !selected || sharing) return;
    setSharing(true);
    try {
      const result = await shareReportPdf(client, detail.id, selected.month, t('report.pdf.share'), detail.document?.farmName ?? '');
      if (result === 'unavailable') toast.show({ message: t('report.pdf.noShare'), tone: 'error' });
    } catch (error) {
      toast.show({ message: t((error as Error).name === 'NetworkError' ? 'report.pdf.offline' : 'report.pdf.failed'), tone: 'error' });
    } finally {
      setSharing(false);
    }
  };

  const reloadAll = () => {
    setMade(null);
    setUpdateFailed(null);
    // With a list on screen this is a pull to refresh: keep it, and let the spinner follow the read.
    if (months.data === null) months.reload();
    else months.refresh();
    report.reload();
    if (canCreate) subscription.reload();
  };

  const monthsError = months.data === null && months.status === 'error';
  const loadError = monthsError || report.error !== null;
  const ready = !loadError && detail?.status === 'COMPLETED' && detail.document !== null;

  const arrow = (direction: 'left' | 'right', target: number) => {
    const item = items[target];
    return (
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={t(direction === 'left' ? 'report.month.previous' : 'report.month.next')}
        accessibilityState={{ disabled: !item }}
        disabled={!item}
        pressedStyle="overlay"
        onPress={() => item && setMonth(item.month)}
        testID={direction === 'left' ? 'report-older' : 'report-newer'}
        style={{ width: tokens.touchTarget.min, minHeight: tokens.touchTarget.min, alignItems: 'center', justifyContent: 'center', opacity: item ? 1 : 0.35 }}
      >
        <ChevronIcon direction={direction} color={colors.foreground} />
      </PressableSurface>
    );
  };

  const pdfButton =
    ready && detail.hasPdf ? (
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={t('report.pdf.label')}
        accessibilityState={{ busy: sharing, disabled: sharing }}
        disabled={sharing}
        pressedStyle="overlay"
        onPress={() => void share()}
        testID="report-pdf"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: tokens.spacing.xs,
          minHeight: tokens.touchTarget.min,
          minWidth: stacked ? undefined : 84,
          paddingHorizontal: tokens.spacing.md,
          borderRadius: tokens.radius.md,
          backgroundColor: colors.primary,
          opacity: sharing ? 0.6 : 1,
        }}
      >
        <DownloadIcon color={colors.primaryForeground} />
        <Text role="label" color="primaryForeground" style={{ fontWeight: '700' }}>
          {t('report.pdf.short')}
        </Text>
      </PressableSurface>
    ) : null;

  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="report-sticky-controls">
      {selected ? (
        <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
          <View style={{ flex: stacked ? undefined : 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.md }}>
            {arrow('left', index + 1)}
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={t('report.month.choose', { month: label(selected.month) })}
              pressedStyle="overlay"
              onPress={() => setPicking(true)}
              testID="report-month"
              style={{ flex: 1, minWidth: 0, flexDirection: 'row', gap: tokens.spacing.xs, minHeight: tokens.touchTarget.min, alignItems: 'center', justifyContent: 'center' }}
            >
              <Text role="label" color="foreground" style={{ fontWeight: '700', flexShrink: 1, textAlign: 'center' }}>
                {label(selected.month)}
              </Text>
              <ChevronIcon direction="down" size={14} color={colors.mutedForeground} />
            </PressableSurface>
            {arrow('right', index - 1)}
          </View>
          {pdfButton}
        </View>
      ) : null}
      {/* Soft fog under the sticky controls, as on Purchasing: no shadow (ADR-007). */}
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT }}>
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id="reportStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill="url(#reportStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  /** "Prepare" / "Try again", or why this account cannot. */
  const makeAction = (actionLabel: string) => {
    // Permission first: someone who may not prepare is never asked to upgrade the plan.
    if (!canCreate)
      return (
        <Text role="label" color="mutedForeground" style={{ textAlign: 'center' }}>
          {t('report.missing.noPermission')}
        </Text>
      );
    if (planBlocked)
      return (
        <>
          <Text role="label" color="mutedForeground" style={{ textAlign: 'center' }} testID="report-plan-blocked">
            {t('report.plan.body')}
          </Text>
          {can(permissions, 'subscription.read') ? (
            <Button label={t('report.plan.cta')} variant="secondary" size="md" onPress={() => router.push('/subscription')} testID="report-plan-cta" />
          ) : null}
        </>
      );
    return (
      <>
        <Button label={actionLabel} size="lg" loading={making} onPress={() => void make(false)} testID="report-make" />
        {errorLine}
      </>
    );
  };

  const errorLine = makeError ? (
    <Text role="label" color="destructiveText" accessibilityRole="alert" style={{ textAlign: 'center' }} testID="report-make-error">
      {t(makeErrorKey(makeError))}
    </Text>
  ) : null;

  const skeleton = (
    <View testID="report-loading" style={{ alignSelf: 'stretch' }}>
      <SkeletonList rows={5} />
    </View>
  );

  const content = (): ReactNode => {
    if (loadError) {
      const error = report.error as Error | null;
      // `useLoaded` keeps no error: a failed month list is treated as the connection, the usual cause.
      const offline = monthsError || error?.name === 'NetworkError';
      return (
        <ErrorState
          kind="network"
          title={t(offline ? 'report.offline.title' : 'report.loadError')}
          message={offline ? t('report.offline.body') : undefined}
          onRetry={reloadAll}
          testID="report-error"
        />
      );
    }
    if (months.data === null) return skeleton;
    if (!selected) return <EmptyState testID="report-empty" title={t('report.empty.title')} description={t('report.empty.body')} />;
    const name = label(selected.month);
    if (!summary) {
      return (
        <Message testID="report-missing" title={t('report.missing.title', { month: name })} body={canCreate && !planBlocked ? t('report.missing.body') : undefined}>
          {makeAction(t('report.prepare'))}
        </Message>
      );
    }
    if (status === 'FAILED') {
      return (
        <Message testID="report-failed" title={t('report.failed.title', { month: name })} body={failureLabel(t, detail?.errorCategory ?? summary.errorCategory)}>
          {makeAction(t('common.retry'))}
        </Message>
      );
    }
    if (status === 'QUEUED' || status === 'PROCESSING') {
      return (
        <Message testID="report-pending" title={t('report.pending.title', { month: name })} body={t(report.timedOut ? 'report.pending.timedOut' : 'report.pending.body')}>
          {report.timedOut ? (
            <Button label={t('report.pending.check')} variant="secondary" size="md" onPress={report.reload} testID="report-check" />
          ) : (
            skeleton
          )}
        </Message>
      );
    }
    if (!detail?.document) return skeleton;
    const doc = detail.document;
    const generated = new Date(doc.generatedAt);
    return (
      <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: tokens.spacing.sm }}>
          <Text role="caption" color="mutedForeground" style={{ flexGrow: 1, flexShrink: 1, width: stacked ? '100%' : undefined }} testID="report-prepared">
            {t('report.prepared', { farm: doc.farmName, date: format.dateSafe(generated) })}
          </Text>
          {canCreate && !planBlocked ? (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={t('report.update')}
              accessibilityState={{ busy: making, disabled: making }}
              disabled={making}
              pressedStyle="overlay"
              onPress={() => void make(true)}
              testID="report-update"
              style={{ minHeight: tokens.touchTarget.min, justifyContent: 'center', paddingHorizontal: tokens.spacing.xs, opacity: making ? 0.5 : 1 }}
            >
              <Text role="label" color="primaryText" numberOfLines={1} style={{ fontWeight: '700' }}>
                {t('report.update')}
              </Text>
            </PressableSurface>
          ) : null}
        </View>
        {errorLine}
        {updateFailed === selected.month ? (
          <Text role="label" color="destructiveText" accessibilityRole="alert" testID="report-update-failed">
            {t('report.update.failed')}
          </Text>
        ) : null}
        <ReportBody
          key={detail.id}
          doc={doc}
          canViewFinance={can(permissions, 'finance.read')}
          canOpenAnimal={can(permissions, 'cattle.read')}
          previousMonth={doc.previousMonth ? label(doc.previousMonth) : null}
        />
      </>
    );
  };

  // Another month starts at its top.
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [selected?.month]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-reports">
      <ScrollView
        ref={scroll}
        testID="report-scroll"
        stickyHeaderIndices={[0]}
        contentContainerStyle={{ paddingBottom: tokens.spacing.lg, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={months.refreshing} onRefresh={reloadAll} tintColor={colors.primary} />}
      >
        {controls}
        <View style={{ paddingTop: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, gap: tokens.spacing.xs, flexGrow: 1 }}>{content()}</View>
      </ScrollView>
      <MonthSheet visible={picking} months={items} selected={selected?.month ?? ''} label={label} onSelect={setMonth} onClose={() => setPicking(false)} />
    </View>
  );
}
