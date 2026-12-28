/** One place on the board. Own rows are tinted and say "You", so colour is never the only sign. */
import { memo } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useBoardText } from './useBoardText.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing, touchTarget } from '../theme/tokens.ts';
import { MedalIcon } from './BoardIcons.tsx';
import { districtByName } from './districts.ts';
import { changeLabel, points, type BoardEntry } from './scoreboard-model.ts';

export interface BoardRowProps {
  entry: BoardEntry;
  /** Hide the "You" badge where every row is the farm's own. */
  markOwn: boolean;
  /** Only own animals can be explained. */
  onOpen?: (entry: BoardEntry) => void;
}

export const BoardRow = memo(function BoardRow({ entry, markOwn, onOpen }: BoardRowProps) {
  const { t } = useBoardText();
  const { colors } = useTheme();
  const format = useFormat();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const own = markOwn && entry.own;
  const known = districtByName(entry.district);
  const change = changeLabel(entry.change, t, format);
  const details = [
    markOwn ? entry.farmName : null,
    markOwn ? (known ? t(known.labelKey) : entry.district) : null,
    entry.tag,
    entry.litres === null ? null : t('board.litres', { litres: points(entry.litres, format) }),
  ].filter((part): part is string => !!part);
  const score = points(entry.score, format);
  const openable = onOpen !== undefined && entry.cattleId !== null;
  const label = [
    t('board.rank', { rank: format.numberSafe(entry.rank) }),
    entry.title,
    own ? t('board.you') : null,
    ...details,
    t('aqr.partPoints', { points: score, max: format.numberSafe(100) }),
    change,
  ]
    .filter(Boolean)
    .join(', ');
  const style = {
    minHeight: touchTarget.min,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: own ? colors.primaryEdge : colors.border,
    backgroundColor: own ? colors.successTint : colors.card,
  };
  const body = (
    <>
      <View style={{ minWidth: 40, alignItems: 'center' }}>
        {entry.rank <= 3 ? <MedalIcon size={20} color={colors.primary} /> : null}
        <Text role="title">{format.numberSafe(entry.rank)}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, flexDirection: stacked ? 'column' : 'row', gap: spacing.sm, alignItems: stacked ? 'flex-start' : 'center' }}>
        <View style={stacked ? { width: '100%' } : { flex: 1, minWidth: 0 }}>
          <Text role="label">{entry.title}</Text>
          {details.length > 0 ? (
            <Text role="caption" color="mutedForeground">
              {details.join(' · ')}
            </Text>
          ) : null}
          {own ? <StatusBadge tone="success" label={t('board.you')} /> : null}
        </View>
        <View style={{ alignItems: stacked ? 'flex-start' : 'flex-end' }}>
          <Text role="title" color="primaryText">
            {score}
          </Text>
          <Text role="caption" color="mutedForeground">
            {change}
          </Text>
        </View>
      </View>
    </>
  );
  const testID = `board-row-${entry.id}`;
  return openable ? (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('aqr.open')}
      pressedStyle="overlay"
      onPress={() => onOpen(entry)}
      testID={testID}
      style={style}
    >
      {body}
    </PressableSurface>
  ) : (
    <View accessible accessibilityLabel={label} testID={testID} style={style}>
      {body}
    </View>
  );
});
