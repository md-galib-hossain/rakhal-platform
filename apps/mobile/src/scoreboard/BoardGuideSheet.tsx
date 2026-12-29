/**
 * How the Scoreboard works, in plain words: the score, places, equal scores, months, badges and who sees what. Needs no
 * network, so it opens even when the board itself could not load.
 */
import type { ReactNode } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Card } from '../components/display/Card.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { spacing } from '../theme/tokens.ts';
import { BadgeArt } from './BoardArt.tsx';
import { BADGE_AGAIN_KEYS, BADGE_CODES, BADGE_HOW_KEYS, BADGE_KEYS, GUIDE, PART_KEYS, FARM_PART_KEYS } from './scoreboard-model.ts';
import { useBoardText } from './useBoardText.ts';

function Section({ title, testID, children }: { title: string; testID: string; children: ReactNode }) {
  return (
    <Card testID={testID} style={{ gap: spacing.sm }}>
      <Text role="title" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </Card>
  );
}

const PARTS = [
  { title: 'board.category.cow', parts: Object.entries(GUIDE.parts.COW), keys: PART_KEYS },
  { title: 'board.category.heifer', parts: Object.entries(GUIDE.parts.HEIFER), keys: PART_KEYS },
  { title: 'board.category.calf', parts: Object.entries(GUIDE.parts.CALF), keys: PART_KEYS },
  { title: 'board.view.farms', parts: Object.entries(GUIDE.parts.FARM), keys: FARM_PART_KEYS },
] as const satisfies readonly { title: MessageKey; parts: [string, number][]; keys: Record<string, MessageKey> }[];

const TIES: readonly MessageKey[] = ['board.guide.tie1', 'board.guide.tie2', 'board.guide.tie3'];

export function BoardGuideSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useBoardText();
  const n = useFormat().numberSafe;
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <HealthSheetFrame visible={visible} title={t('board.guide.title')} onClose={onClose} testID="board-guide">
      <Section title={t('board.guide.score')} testID="guide-score">
        <Text>{t('board.guide.scoreBody')}</Text>
        {PARTS.map(({ title, parts, keys }) => (
          <View key={title} accessible>
            <Text role="label" weight="semibold">
              {t(title)}
            </Text>
            <Text>{parts.map(([key, max]) => `${t((keys as Record<string, MessageKey>)[key]!)} ${n(max)}`).join(' · ')}</Text>
          </View>
        ))}
        <Text>{t('aqr.rules.daily')}</Text>
        <Text>{t('board.guide.scoreTap')}</Text>
      </Section>

      <Section title={t('board.guide.places')} testID="guide-places">
        <Text>{t('board.guide.placesBody')}</Text>
        <Text>{t('board.guide.placesLists')}</Text>
        <Text>{t('board.guide.placesFarm', { needed: n(GUIDE.minLoggedDays), window: n(GUIDE.windowDays), days: n(GUIDE.onTimeDays) })}</Text>
      </Section>

      <Section title={t('board.guide.ties')} testID="guide-ties">
        <Text>{t('board.guide.tiesBody')}</Text>
        {TIES.map((key, i) => (
          <View key={key} accessible style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Text weight="semibold" color="primaryText">
              {`${n(i + 1)}.`}
            </Text>
            <Text style={{ flex: 1 }}>{t(key)}</Text>
          </View>
        ))}
      </Section>

      <Section title={t('board.guide.months')} testID="guide-months">
        <Text>{t('board.guide.monthsBody')}</Text>
      </Section>

      <Section title={t('board.badges')} testID="guide-badges">
        <Text>{t('board.guide.badgesBody')}</Text>
        {BADGE_CODES.map((code) => (
          <View
            key={code}
            accessible
            testID={`guide-badge-${code}`}
            style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: spacing.sm }}
          >
            <BadgeArt code={code} earned size={44} />
            <View style={stacked ? { width: '100%' } : { flex: 1, minWidth: 0 }}>
              <Text role="label" weight="semibold">
                {t(BADGE_KEYS[code])}
              </Text>
              <Text>{t(BADGE_HOW_KEYS[code])}</Text>
              <Text role="caption" color="mutedForeground">
                {t(BADGE_AGAIN_KEYS[code])}
              </Text>
            </View>
          </View>
        ))}
        <Text>{t('board.guide.streakLate', { days: n(GUIDE.onTimeDays) })}</Text>
      </Section>

      <Section title={t('board.guide.privacy')} testID="guide-privacy">
        <Text>{t('board.guide.privacyBody')}</Text>
        <Text>{t('board.join.shown')}</Text>
        <Text>{t('board.join.hidden')}</Text>
        <Text>{t('board.guide.plan')}</Text>
      </Section>
    </HealthSheetFrame>
  );
}
