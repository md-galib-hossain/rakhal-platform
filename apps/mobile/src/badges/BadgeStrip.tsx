/** The badges an animal shows, as small rosettes. Each badge has its own emblem, and the whole strip reads their names. */
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useBoardText } from '../scoreboard/useBoardText.ts';
import { BadgeArt } from '../scoreboard/BoardArt.tsx';
import { BADGE_KEYS } from '../scoreboard/scoreboard-model.ts';
import type { AnimalBadgeCode } from './badge-model.ts';

export function BadgeStrip({
  codes,
  size = 20,
  style,
  testID,
}: {
  codes: readonly AnimalBadgeCode[] | undefined;
  size?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const label = useBadgeNames(codes);
  if (!codes || codes.length === 0) return null;
  return (
    <View accessible accessibilityLabel={label} testID={testID} style={[{ flexDirection: 'row', gap: 2 }, style]}>
      {codes.map((code) => (
        <BadgeArt key={code} code={code} earned size={size} />
      ))}
    </View>
  );
}

/** "Badges: Top milker, 90 days healthy" for labels; empty when there are none. */
export function useBadgeNames(codes: readonly AnimalBadgeCode[] | undefined): string {
  const { t } = useBoardText();
  return codes && codes.length > 0 ? `${t('board.badges')}: ${codes.map((c) => t(BADGE_KEYS[c])).join(', ')}` : '';
}
