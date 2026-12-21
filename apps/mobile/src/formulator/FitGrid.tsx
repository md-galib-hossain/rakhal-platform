/**
 * Compact nutrient grid (T-20261221-galib-01): one slim row per nutrient with its supply against the need, a bar that
 * moves when the recipe changes (LESSONS "Values move"), and a status badge (colour is never the only signal: the badge
 * carries a word, and a short/over line carries the number). A nutrient the feed items do not measure reads "Not
 * measured", never a silent 0. Each row is one accessible element with the full sentence as its label.
 * ADR-007: no shadows; rows are separated by a 1px border.
 */
import { View } from 'react-native';
import { StatusBadge, type StatusTone } from '../components/display/StatusBadge.tsx';
import { AnimatedBar } from '../components/motion/AnimatedBar.tsx';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import type { FitRow, FitState } from './fit.ts';
import { NUTRIENT_UNIT, type NutrientId, type NutrientUnit } from './formula-math.ts';

export const NUTRIENT_LABEL: Readonly<Record<NutrientId, MessageKey>> = {
  dm: 'formulator.nutrient.dm',
  cp: 'formulator.nutrient.cp',
  me: 'formulator.nutrient.me',
  fat: 'formulator.nutrient.fat',
  ndf: 'formulator.nutrient.ndf',
  adf: 'formulator.nutrient.adf',
  tdn: 'formulator.nutrient.tdn',
  starch: 'formulator.nutrient.starch',
  rdp: 'formulator.nutrient.rdp',
  rup: 'formulator.nutrient.rup',
  calcium: 'formulator.nutrient.calcium',
  phosphorus: 'formulator.nutrient.phosphorus',
};

export const UNIT_LABEL: Readonly<Record<NutrientUnit, MessageKey>> = {
  kg: 'formulator.unit.kg',
  MJ: 'formulator.unit.mj',
  g: 'formulator.unit.g',
};

const STATE_LABEL: Readonly<Record<FitState, MessageKey>> = {
  ok: 'formulator.fit.ok',
  warn: 'formulator.fit.warn',
  bad: 'formulator.fit.bad',
  unknown: 'formulator.fit.unknown',
  none: 'formulator.fit.none',
};

const STATE_TONE: Readonly<Record<FitState, StatusTone>> = {
  ok: 'success',
  warn: 'warning',
  bad: 'destructive',
  unknown: 'neutral',
  none: 'neutral',
};

/** Decimals shown for a figure: minerals in grams keep one, the rest two. */
export const decimalsOf = (unit: NutrientUnit): number => (unit === 'g' ? 1 : 2);

export interface FitGridProps {
  rows: readonly FitRow[];
  /** Which rows to show (default all). */
  ids?: readonly NutrientId[];
  testID?: string;
}

export function FitGrid({ rows, ids, testID = 'fit-grid' }: FitGridProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const shown = ids ? rows.filter((r) => ids.includes(r.id)) : rows;

  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.md, overflow: 'hidden' }}>
      {shown.map((row, index) => {
        const unit = NUTRIENT_UNIT[row.id];
        const unitText = t(UNIT_LABEL[unit]);
        const decimals = decimalsOf(unit);
        const name = t(NUTRIENT_LABEL[row.id]);
        const stateText = t(STATE_LABEL[row.state]);
        const supplyText = format.numberSafe(row.supply, { fractionDigits: decimals });
        const needText = row.need === null ? null : format.numberSafe(row.need, { fractionDigits: decimals });
        const label =
          needText === null
            ? t('formulator.fit.rowNoNeed', { name, supply: supplyText, unit: unitText, state: stateText })
            : t('formulator.fit.row', { name, supply: supplyText, need: needText, unit: unitText, state: stateText });
        const fillColor =
          row.state === 'bad' ? colors.destructive : row.state === 'warn' ? colors.warning : row.state === 'ok' ? colors.success : colors.mutedForeground;
        const fraction = row.need && row.need > 0 ? Math.min(row.supply / row.need, 1) : 0;
        const delta =
          row.deltaPct === null || row.state === 'ok'
            ? null
            : row.deltaPct < 0
              ? t('formulator.fit.short', { pct: format.numberSafe(Math.abs(row.deltaPct), { fractionDigits: 1 }) })
              : t('formulator.fit.over', { pct: format.numberSafe(row.deltaPct, { fractionDigits: 1 }) });
        return (
          <View
            key={row.id}
            accessible
            accessibilityLabel={label}
            testID={`${testID}-${row.id}`}
            style={{
              paddingHorizontal: tokens.spacing.sm,
              paddingVertical: tokens.spacing.xs + 2,
              gap: 4,
              borderTopWidth: index === 0 ? 0 : 1,
              borderTopColor: colors.border,
              backgroundColor: colors.card,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
              <Text role="label" color="foreground" style={{ flex: 1, minWidth: 0, fontWeight: '700' }}>
                {name}
              </Text>
              <StatusBadge tone={STATE_TONE[row.state]} label={stateText} singleLine testID={`${testID}-${row.id}-badge`} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
              {row.state === 'unknown' ? (
                <Text role="body" color="mutedForeground" style={{ fontWeight: '700' }}>
                  {'\u2013'}
                </Text>
              ) : (
                <AnimatedNumber
                  value={row.supply}
                  digits={decimals}
                  format={(n) => format.numberSafe(n, { fractionDigits: decimals })}
                  role="body"
                  color="foreground"
                  style={{ fontWeight: '700' }}
                />
              )}
              <Text role="caption" color="mutedForeground">
                {needText !== null ? `/ ${needText} ${unitText}` : unitText}
              </Text>
              {delta ? (
                <Text role="caption" color={row.state === 'bad' ? 'destructiveText' : 'warningText'}>
                  {delta}
                </Text>
              ) : null}
              {row.max !== null ? (
                <Text role="caption" color="mutedForeground">
                  {t('formulator.fit.maxNote', { max: `${format.numberSafe(row.max, { fractionDigits: decimals })} ${unitText}` })}
                </Text>
              ) : null}
            </View>
            {row.need !== null ? (
              <AnimatedBar
                fraction={fraction}
                fillColor={fillColor}
                trackStyle={{ height: 6, borderRadius: tokens.radius.full, backgroundColor: colors.muted, overflow: 'hidden' }}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
