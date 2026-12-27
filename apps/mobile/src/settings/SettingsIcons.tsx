/** Line icons of the Settings rows, same 24-box stroke style as the milk icons. */
import Svg, { Circle, Path } from 'react-native-svg';

export type SettingsIconName = 'farm' | 'language' | 'theme' | 'bell' | 'shield' | 'sync' | 'sessions';

const PATHS: Record<SettingsIconName, string[]> = {
  farm: ['M3 10.5 12 3l9 7.5', 'M5 9v12h14V9', 'M10 21v-6h4v6'],
  language: ['M3 12h18', 'M12 3c2.5 2.5 3.5 5.5 3.5 9S14.5 18.5 12 21', 'M12 3C9.5 5.5 8.5 8.5 8.5 12s1 6.5 3.5 9'],
  theme: ['M12 7a5 5 0 0 1 0 10z'],
  bell: ['M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9', 'M13.7 21a2 2 0 0 1-3.4 0'],
  shield: ['M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z', 'm9 12 2 2 4-4'],
  sync: ['M20 11a8 8 0 0 0-14-4L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14 4l2-2', 'M20 20v-5h-5'],
  sessions: ['M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z'],
};

const ROUND: readonly SettingsIconName[] = ['language', 'theme'];

export function SettingsIcon({ name, size = 20, color }: { name: SettingsIconName; size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {ROUND.includes(name) ? <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={2} /> : null}
      {PATHS[name].map((d) => (
        <Path key={d} d={d} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </Svg>
  );
}
