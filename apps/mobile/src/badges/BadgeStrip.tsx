/** The badges an animal shows, as small rosettes. Each badge has its own emblem, and the whole strip reads their names. */
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useBoardText } from '../scoreboard/useBoardText.ts';
import { BadgeArt } from '../scoreboard/BoardArt.tsx';
import { BADGE_KEYS } from '../scoreboard/scoreboard-model.ts';
import type { AnimalBadgeCode, BadgeTimes } from './badge-model.ts';

export function BadgeStrip({
  codes,
  times,
  size = 20,
  style,
  testID,
}: {
  codes: readonly AnimalBadgeCode[] | undefined;
  times?: BadgeTimes;
  size?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const label = useBadgeNames(codes, times);
  const format = useFormat();
  if (!codes || codes.length === 0) return null;
  return (
    <View accessible accessibilityLabel={label} testID={testID} style={[{ flexDirection: 'row', gap: 2 }, style]}>
      {codes.map((code) => {
        const count = times?.[code];
        return (
          <View key={code} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <BadgeArt code={code} earned size={size} />
            {count ? (
              <Text role="caption" weight="semibold" testID={`badge-count-${code}`}>
                ×{format.numberSafe(count)}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** "Badges: Top milker (Earned 2 times), 90 days healthy" for labels; empty when there are none. */
export function useBadgeNames(codes: readonly AnimalBadgeCode[] | undefined, times?: BadgeTimes): string {
  const { t } = useBoardText();
  const format = useFormat();
  if (!codes || codes.length === 0) return '';
  const names = codes.map((c) => {
    const count = times?.[c];
    return count ? `${t(BADGE_KEYS[c])} (${t('board.times', { count: format.numberSafe(count) })})` : t(BADGE_KEYS[c]);
  });
  return `${t('board.badges')}: ${names.join(', ')}`;
}
