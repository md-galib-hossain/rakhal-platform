/** Crown: the More-menu mark for Subscription. Decorative; the label beside it carries the meaning. */
import Svg, { Path } from 'react-native-svg';

export function SubscriptionIcon({ size = 22, color, focused = false }: { size?: number; color: string; focused?: boolean }) {
  const width = focused ? 2.4 : 1.8;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M4 17 3 7l5 4 4-6 4 6 5-4-1 10Z" stroke={color} strokeWidth={width} strokeLinejoin="round" />
      <Path d="M5 20h14" stroke={color} strokeWidth={width} strokeLinecap="round" />
    </Svg>
  );
}
