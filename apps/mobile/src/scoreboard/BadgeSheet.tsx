/** The trophy shelf: every badge, earned ones in colour with who earned them, the others locked with how to earn them. */
import { View, useWindowDimensions } from 'react-native';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { AnimatedBar } from '../components/motion/AnimatedBar.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { boardArt as art } from '../theme/mobile-only.ts';
import { radius, spacing } from '../theme/tokens.ts';
import { BadgeArt, FlameArt } from './BoardArt.tsx';
import { BADGE_AGAIN_KEYS, BADGE_HOW_KEYS, BADGE_KEYS, badgeShelf, monthLabel, nextStreakGoal, type Badge } from './scoreboard-model.ts';
import { useBoardText } from './useBoardText.ts';

const MONTH = /^\d{4}-\d{2}$/;

export function BadgeSheet({ visible, badges, streakDays, onClose }: { visible: boolean; badges: Badge[] | null; streakDays: number; onClose: () => void }) {
  const { t, locale, digits } = useBoardText();
  const { colors } = useTheme();
  const format = useFormat();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const next = nextStreakGoal(streakDays);
  const n = format.numberSafe;
  return (
    <HealthSheetFrame visible={visible} title={t('board.badges')} onClose={onClose} testID="badge-sheet">
      <View style={{ gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, backgroundColor: art.stage }} testID="badge-streak">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <FlameArt size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text role="caption" style={{ color: art.onStage }}>
              {t('board.streak')}
            </Text>
            <Text role="h2" style={{ color: art.gold }}>
              {t('board.streakDays', { count: n(streakDays) })}
            </Text>
          </View>
        </View>
        <AnimatedBar
          fraction={next ? streakDays / next.goal : 1}
          fillColor={art.gold}
          trackStyle={{ height: 10, borderRadius: 5, backgroundColor: art.stageTop }}
          fromZero
        />
        <Text role="caption" style={{ color: art.onStage }}>
          {next ? t('board.nextStreak', { left: n(next.left), goal: n(next.goal) }) : t('board.streakAll')}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.sm }}>
        {badgeShelf(badges ?? []).map(({ code, earned }) => {
          const last = earned[0];
          return (
            <View
              key={code}
              accessible
              testID={`badge-${code}`}
              style={{
                width: stacked ? '100%' : '48.5%',
                alignItems: 'center',
                gap: spacing.xs,
                padding: spacing.sm,
                borderRadius: radius.lg,
                borderWidth: 1,
                borderColor: last ? art.metals[1].mid : colors.border,
                backgroundColor: last ? colors.card : colors.muted,
              }}
            >
              <BadgeArt code={code} earned={!!last} size={64} />
              <Text role="label" weight="semibold" style={{ textAlign: 'center', width: '100%' }}>
                {t(BADGE_KEYS[code])}
              </Text>
              {last ? (
                <>
                  <Text role="caption" color="mutedForeground" style={{ textAlign: 'center', width: '100%' }}>
                    {[last.name ?? t('board.badge.farm'), MONTH.test(last.key) ? monthLabel(last.key, locale, digits) : null].filter(Boolean).join(' · ')}
                  </Text>
                  {earned.length > 1 ? (
                    <Text role="caption" color="primaryText" style={{ textAlign: 'center', width: '100%' }}>
                      {t('board.times', { count: n(earned.length) })}
                    </Text>
                  ) : null}
                </>
              ) : (
                <>
                  <Text role="caption" weight="semibold" style={{ textAlign: 'center', width: '100%' }}>
                    {t('board.notYet')}
                  </Text>
                </>
              )}
              <Text role="caption" style={{ textAlign: 'center', width: '100%' }}>
                {t(BADGE_HOW_KEYS[code])}
              </Text>
              <Text role="caption" color="mutedForeground" style={{ textAlign: 'center', width: '100%' }}>
                {t(BADGE_AGAIN_KEYS[code])}
              </Text>
            </View>
          );
        })}
      </View>
    </HealthSheetFrame>
  );
}
