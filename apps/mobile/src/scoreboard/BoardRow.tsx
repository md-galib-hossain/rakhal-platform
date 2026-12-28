/** A place in the list. The first three wear their garland here too (large text sizes, where there is no podium). */
import { memo } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { boardArt as art } from '../theme/mobile-only.ts';
import { radius, spacing, touchTarget } from '../theme/tokens.ts';
import { ChangeArrow, CowbellMedal, Garland, Portrait, YouTag, type PortraitKind } from './BoardArt.tsx';
import { canOpen, metalOf, type BoardEntry } from './scoreboard-model.ts';
import { useEntryText } from './useEntryText.ts';

export interface BoardRowProps {
  entry: BoardEntry;
  kind: PortraitKind;
  /** Hide the "You" badge where every row is the farm's own. */
  markOwn: boolean;
  /** An own animal explains her score; other animals and farms open their profile. */
  onOpen?: (entry: BoardEntry) => void;
}

export const BoardRow = memo(function BoardRow({ entry, kind, markOwn, onOpen }: BoardRowProps) {
  const { t, rank, score, change, details, label, hint } = useEntryText(entry, markOwn);
  const { colors } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const own = markOwn && entry.own;
  const metal = metalOf(entry.rank);
  const style = {
    minHeight: touchTarget.primary,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: metal ? 2 : 1,
    borderColor: metal ? art.metals[metal].mid : own ? colors.primaryEdge : colors.border,
    backgroundColor: own ? colors.successTint : colors.card,
  };
  const body = (
    <>
      {metal ? (
        <View style={{ alignItems: 'center' }}>
          <Garland metal={metal} kind={kind} seed={entry.publicId ?? entry.title} size={76} />
          <View style={{ marginTop: -20 }}>
            <CowbellMedal metal={metal} label={rank} size={32} />
          </View>
        </View>
      ) : (
        <>
          <Text role="title" weight="semibold" color="mutedForeground" style={{ minWidth: 28, textAlign: 'center' }}>
            {rank}
          </Text>
          <View style={{ padding: 2, borderRadius: radius.full, borderWidth: 2, borderColor: own ? colors.primaryEdge : colors.border }}>
            <Portrait kind={kind} seed={entry.publicId ?? entry.title} size={40} />
          </View>
        </>
      )}
      <View style={{ flex: 1, minWidth: 0, flexDirection: stacked ? 'column' : 'row', gap: spacing.sm, alignItems: stacked ? 'flex-start' : 'center' }}>
        <View style={stacked ? { width: '100%' } : { flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            {/* Fills the row: Android clips the last word of content-sized text in Bangla. */}
            <Text role="label" weight="semibold" style={{ flex: 1 }}>
              {entry.title}
            </Text>
            {own ? <YouTag label={t('board.you')} /> : null}
          </View>
          {details.length > 0 ? (
            <Text role="caption" color={own ? 'foreground' : 'mutedForeground'}>
              {details.join(' · ')}
            </Text>
          ) : null}
        </View>
        <View style={{ alignItems: stacked ? 'flex-start' : 'flex-end' }}>
          <Text role="title" weight="semibold" color="primaryText" style={{ fontVariant: ['tabular-nums'] }}>
            {score}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {entry.change ? <ChangeArrow up={entry.change > 0} color={entry.change > 0 ? colors.primaryText : colors.destructiveText} /> : null}
            <Text role="caption" color={own ? 'foreground' : 'mutedForeground'}>
              {change}
            </Text>
          </View>
        </View>
      </View>
    </>
  );
  const testID = `board-row-${entry.id}`;
  return onOpen !== undefined && canOpen(entry) ? (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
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

/** The farm's best place, always in view under the list. */
export function OwnPlaceBar({ entry, kind, onOpen }: { entry: BoardEntry; kind: PortraitKind; onOpen?: (entry: BoardEntry) => void }) {
  const { t, rank, score, label, hint } = useEntryText(entry, true);
  const style = {
    minHeight: touchTarget.primary,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderTopWidth: 2,
    borderColor: art.goldDeep,
    backgroundColor: art.gold,
  };
  const body = (
    <>
      <Text role="h2" style={{ color: art.ink, minWidth: 28, textAlign: 'center' }}>
        {rank}
      </Text>
      <Portrait kind={kind} seed={entry.publicId ?? entry.title} size={40} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="caption" style={{ color: art.ink }}>
          {t('board.yourBest')}
        </Text>
        <Text role="label" weight="semibold" style={{ color: art.ink }}>
          {entry.title}
        </Text>
      </View>
      <Text role="h2" style={{ color: art.ink, fontVariant: ['tabular-nums'] }}>
        {score}
      </Text>
    </>
  );
  const testID = `board-row-${entry.id}`;
  const spoken = `${t('board.yourBest')}, ${label}`;
  return onOpen !== undefined && canOpen(entry) ? (
    <PressableSurface accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={hint} pressedStyle="overlay" focusInset onPress={() => onOpen(entry)} testID={testID} style={style}>
      {body}
    </PressableSurface>
  ) : (
    <View accessible accessibilityLabel={spoken} testID={testID} style={style}>
      {body}
    </View>
  );
}
