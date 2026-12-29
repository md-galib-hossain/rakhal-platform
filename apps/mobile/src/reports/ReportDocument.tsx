/**
 * The finished report, read top to bottom: a summary (milk large, three figures under it), one bordered group per area
 * with a line per figure, what needs attention, and how complete the records were. Per-animal and per-item detail stays
 * closed until asked for. Every number comes from the report; nothing is computed here. ADR-007: 1px border, no shadow.
 */
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { DailyMilkChart } from './DailyMilkChart.tsx';
import { ChevronIcon } from './ReportIcons.tsx';
import {
  changeText,
  exceptionLabel,
  figure,
  headline,
  metricLabel,
  noteLabel,
  rowName,
  sectionLabel,
  sourceLabel,
  visibleSections,
  type Metric,
  type ReportDocumentData,
  type Section,
} from './reports-model.ts';

function Group({ title, note, testID, children }: { title?: string; note?: string | null; testID: string; children: ReactNode }) {
  const { colors, tokens } = useTheme();
  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.lg, backgroundColor: colors.card, paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.sm }}>
      {title ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', columnGap: tokens.spacing.sm, paddingBottom: tokens.spacing.xs }}>
          <Text role="title" color="foreground" accessibilityRole="header" style={{ fontWeight: '700', flexGrow: 1 }}>
            {title}
          </Text>
          {note ? (
            <Text role="caption" color="mutedForeground" numberOfLines={1}>
              {note}
            </Text>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Name (and where the figure comes from) on the left, figure and change on the right. Read as one line. */
function FigureRow({ metric, previousMonth, divided }: { metric: Metric; previousMonth: string | null; divided: boolean }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  // Large text: the figure goes under its name, or its unit is cut off in Bangla.
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const align = stacked ? 'left' : 'right';
  const name = metricLabel(t, metric.id);
  const source = sourceLabel(t, metric.source);
  const value = figure(t, format, metric.value);
  const change = changeText(format, metric.comparison);
  // No honest percentage (sign flip, or the old figure was 0): show the old figure instead.
  const before =
    change === null && previousMonth && metric.comparison?.previous.state === 'value'
      ? t('report.previous', { month: previousMonth, value: figure(t, format, metric.comparison.previous) })
      : null;
  const spoken = [name, value, change && previousMonth ? `${t('report.compare', { month: previousMonth })} ${change}` : before, source];
  return (
    <View
      accessible
      accessibilityLabel={spoken.filter(Boolean).join(', ')}
      testID={`report-row-${metric.id}`}
      style={{ flexDirection: stacked ? 'column' : 'row', gap: stacked ? tokens.spacing.xs : tokens.spacing.md, paddingVertical: tokens.spacing.sm, borderTopWidth: divided ? 1 : 0, borderTopColor: colors.border }}
    >
      <View style={stacked ? undefined : { flex: 1, minWidth: 0 }}>
        <Text role="label" color="foreground">
          {name}
        </Text>
        {source ? (
          <Text role="caption" color="mutedForeground">
            {source}
          </Text>
        ) : null}
      </View>
      <View style={stacked ? undefined : { alignItems: 'flex-end', maxWidth: '60%' }}>
        <Text role="label" color={metric.value.state === 'value' ? 'foreground' : 'mutedForeground'} weight={metric.value.state === 'value' ? 'semibold' : 'regular'} style={{ textAlign: align }}>
          {value}
        </Text>
        {change ?? before ? (
          <Text role="caption" color="mutedForeground" style={{ textAlign: align }}>
            {change ?? before}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function Detail({ metric }: { metric: Metric }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const byItem = metric.id === 'feed.low_stock_items' || metric.id === 'feed.recorded_actual_kg';
  const title = t(byItem ? 'report.byItem' : 'report.byAnimal', { name: metricLabel(t, metric.id) });
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        pressedStyle="overlay"
        onPress={() => setOpen((v) => !v)}
        testID={`report-detail-${metric.id}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm, minHeight: tokens.touchTarget.min }}
      >
        <Text role="label" color="primaryText" style={{ flex: 1 }}>
          {title}
        </Text>
        <ChevronIcon direction={open ? 'up' : 'down'} size={16} color={colors.mutedForeground} />
      </PressableSurface>
      {open
        ? metric.rows.map((row, i) => (
            <View key={`${row.key}-${i}`} accessible style={{ flexDirection: 'row', gap: tokens.spacing.md, paddingVertical: tokens.spacing.xs }}>
              <Text role="caption" color="foreground" style={{ flex: 1 }}>
                {rowName(t, row)}
              </Text>
              <Text role="caption" color="mutedForeground" style={{ textAlign: 'right' }}>
                {figure(t, format, row.value)}
              </Text>
            </View>
          ))
        : null}
    </View>
  );
}

function AreaGroup({ section, previousMonth }: { section: Section; previousMonth: string | null }) {
  const { t } = useLocale();
  const series = section.metrics.find((m) => m.series.length > 0);
  const chart = series && series.series.some((p) => p.value.state === 'value' && p.value.value > 0) ? series : null;
  // The daily series is the chart; "top" and "lowest" lists are only their rows.
  const figures = section.metrics.filter((m) => m !== series && !/^milk\.(top|bottom)_cow_avg_yield$/.test(m.id));
  const compared = previousMonth !== null && figures.some((m) => m.comparison?.percentChange != null);
  return (
    <Group title={sectionLabel(t, section)} note={compared ? t('report.compare', { month: previousMonth }) : null} testID={`report-section-${section.domain}`}>
      {chart ? <DailyMilkChart series={chart.series} /> : null}
      {figures.map((metric, i) => (
        <FigureRow key={metric.id} metric={metric} previousMonth={previousMonth} divided={i > 0 || chart !== null} />
      ))}
      {section.metrics
        .filter((m) => m !== series && m.rows.length > 0)
        .map((metric) => (
          <Detail key={metric.id} metric={metric} />
        ))}
    </Group>
  );
}

function Summary({ lead, rest, previousMonth }: { lead: Metric; rest: Metric[]; previousMonth: string | null }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const change = changeText(format, lead.comparison);
  const changeLine = change && previousMonth ? t('report.changeFrom', { change, month: previousMonth }) : null;
  const value = figure(t, format, lead.value);
  return (
    <Group testID="report-summary">
      <View accessible accessibilityLabel={[metricLabel(t, lead.id), value, changeLine].filter(Boolean).join(', ')} style={{ paddingVertical: tokens.spacing.xs }}>
        <Text role="label" color="mutedForeground">
          {metricLabel(t, lead.id)}
        </Text>
        <Text role={lead.value.state === 'value' ? 'stat' : 'title'} color={lead.value.state === 'value' ? 'foreground' : 'mutedForeground'}>
          {value}
        </Text>
        {changeLine ? (
          <Text role="caption" color="mutedForeground">
            {changeLine}
          </Text>
        ) : null}
      </View>
      {rest.length > 0 ? (
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border }}>
          {rest.map((metric, i) => (
            <FigureRow key={metric.id} metric={{ ...metric, source: null }} previousMonth={previousMonth} divided={i > 0} />
          ))}
        </View>
      ) : null}
    </Group>
  );
}

function Attention({ doc, canOpenAnimal }: { doc: ReportDocumentData; canOpenAnimal: boolean }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  return (
    <Group title={t('report.attention.title')} testID="report-attention">
      {doc.exceptions.length === 0 ? (
        <Text role="label" color="mutedForeground">
          {t('report.attention.none')}
        </Text>
      ) : (
        doc.exceptions.map((item, i) => {
          const one = canOpenAnimal && item.cattleIds.length === 1 ? item.cattleIds[0]! : null;
          const count = item.cattleIds.length > 0 ? t('report.attention.animals', { count: format.numberSafe(item.cattleIds.length) }) : null;
          const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: tokens.spacing.sm, minHeight: one ? tokens.touchTarget.min : undefined, paddingVertical: tokens.spacing.sm, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: colors.border };
          const body = (
            <>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text role="label" color="foreground">
                  {exceptionLabel(t, item.code)}
                </Text>
                {count ? (
                  <Text role="caption" color="mutedForeground">
                    {count}
                  </Text>
                ) : null}
              </View>
              {one ? <ChevronIcon direction="right" size={16} color={colors.mutedForeground} /> : null}
            </>
          );
          return one ? (
            <PressableSurface
              key={`${item.code}-${i}`}
              accessibilityRole="button"
              accessibilityLabel={[exceptionLabel(t, item.code), count].filter(Boolean).join(', ')}
              pressedStyle="overlay"
              onPress={() => router.push({ pathname: '/cattle/[id]', params: { id: one } })}
              testID={`report-attention-${i}`}
              style={style}
            >
              {body}
            </PressableSurface>
          ) : (
            <View key={`${item.code}-${i}`} accessible style={style} testID={`report-attention-${i}`}>
              {body}
            </View>
          );
        })
      )}
    </Group>
  );
}

export function ReportBody({ doc, canViewFinance, canOpenAnimal, previousMonth }: { doc: ReportDocumentData; canViewFinance: boolean; canOpenAnimal: boolean; previousMonth: string | null }) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const sections = visibleSections(doc, canViewFinance);
  const { lead, rest } = headline(sections);
  const { expected, recorded } = doc.coverage;
  return (
    <View style={{ gap: tokens.spacing.sm }}>
      {lead ? <Summary lead={lead} rest={rest} previousMonth={previousMonth} /> : null}
      {sections.map((section) => (
        <AreaGroup key={section.id} section={section} previousMonth={previousMonth} />
      ))}
      {!doc.includesFinance && canViewFinance ? (
        <Text role="caption" color="mutedForeground" testID="report-money-missing">
          {t('report.money.missing')}
        </Text>
      ) : null}
      <Attention doc={doc} canOpenAnimal={canOpenAnimal} />
      {expected > 0 || doc.notes.length > 0 ? (
        <View style={{ gap: tokens.spacing.xs, paddingTop: tokens.spacing.xs }} testID="report-quality">
          <Text role="caption" color="foreground" accessibilityRole="header" style={{ fontWeight: '700' }}>
            {t('report.quality.title')}
          </Text>
          {expected > 0 ? (
            <Text role="caption" color="mutedForeground">
              {t('report.quality.coverage', {
                recorded: format.numberSafe(recorded),
                expected: format.numberSafe(expected),
                percent: format.numberSafe(Math.floor((recorded / expected) * 100)),
              })}
            </Text>
          ) : null}
          {doc.notes.map((note) => (
            <Text key={note} role="caption" color="mutedForeground">
              {noteLabel(t, note)}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}
