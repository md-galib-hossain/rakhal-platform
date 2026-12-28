/** Top of the Scoreboard: the farm score (tap = how it is counted), the milk-logging streak and the badges earned. */
import { ScrollView, View } from 'react-native';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useBoardText } from './useBoardText.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing, touchTarget } from '../theme/tokens.ts';
import { FlameIcon, MedalIcon, TrophyIcon } from './BoardIcons.tsx';
import { BADGE_KEYS, changeText, monthLabel, points, type Badge, type Summary } from './scoreboard-model.ts';

const MONTH = /^\d{4}-\d{2}$/;

export function FarmHeader({ summary, badges, onOpen }: { summary: Summary; badges: Badge[] | null; onOpen: () => void }) {
  const { t, locale, digits } = useBoardText();
  const { colors } = useTheme();
  const format = useFormat();
  const n = (value: number) => points(value, format);
  const box = { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: spacing.md };
  const note =
    summary.score === null
      ? t('board.farmLocked', { needed: n(summary.minLoggedDays), window: n(summary.windowDays), logged: n(summary.loggedDays) })
      : changeText(summary.score, summary.previousScore, t, format);
  const shown = (badges ?? []).filter((b) => BADGE_KEYS[b.code]);

  return (
    <View style={{ gap: spacing.sm }}>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={[
          t('board.farmScore'),
          summary.score === null ? t('aqr.noScore') : t('aqr.partPoints', { points: n(summary.score), max: n(100) }),
          note,
        ]
          .filter(Boolean)
          .join(', ')}
        accessibilityHint={t('board.farmHint')}
        pressedStyle="overlay"
        onPress={onOpen}
        testID="board-farm-score"
        style={{ ...box, minHeight: touchTarget.min, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderColor: colors.primaryEdge, backgroundColor: colors.successTint }}
      >
        <TrophyIcon size={32} color={colors.primary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text role="label">{t('board.farmScore')}</Text>
          {summary.score === null ? (
            <Text role="title">{t('aqr.noScore')}</Text>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.xs }}>
              <AnimatedNumber role="h1" color="primaryText" value={summary.score} digits={1} format={n} fromZero />
              <Text color="primaryText">{t('aqr.outOf')}</Text>
            </View>
          )}
          {note ? <Text role="caption">{note}</Text> : null}
          <Text role="caption" color="primaryText">
            {t('board.farmHint')}
          </Text>
        </View>
      </PressableSurface>

      <View accessible style={{ ...box, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }} testID="board-streak">
        <FlameIcon color={colors.warningText} />
        <Text style={{ flex: 1 }}>{t('board.streak')}</Text>
        <Text role="title">{t('board.streakDays', { count: format.numberSafe(summary.streakDays) })}</Text>
      </View>

      {badges === null ? null : (
        <View style={{ gap: spacing.xs }} testID="board-badges">
          <Text role="label" accessibilityRole="header">
            {t('board.badges')}
          </Text>
          {shown.length === 0 ? (
            <Text color="mutedForeground">{t('board.badgesEmpty')}</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: spacing.xs }}>
              {shown.map((b) => (
                <View
                  key={`${b.code}-${b.key}-${b.cattleId ?? ''}`}
                  accessible
                  style={{ ...box, padding: spacing.sm, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: 280 }}
                >
                  <MedalIcon color={colors.primary} />
                  <View style={{ flexShrink: 1 }}>
                    <Text role="label">{t(BADGE_KEYS[b.code]!)}</Text>
                    <Text role="caption" color="mutedForeground">
                      {[b.name ?? t('board.badge.farm'), MONTH.test(b.key) ? monthLabel(b.key, locale, digits) : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      )}
    </View>
  );
}
