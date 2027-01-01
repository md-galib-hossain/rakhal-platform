/**
 * LogoLoader: the Rakhal logo pulsing, for a gate or whole view whose layout is not known yet (use a Skeleton when it is).
 * No visible text; one busy accessibility node labelled "Loading". Native-driver opacity, static under reduce motion.
 */
import { Animated, View, type StyleProp, type ViewStyle } from 'react-native';
import { RakhalLogo } from '../../assets/icons/RakhalLogo.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { usePulseValue } from './Skeleton.tsx';

export interface LogoLoaderProps {
  testID?: string;
  logoTestID?: string;
  style?: StyleProp<ViewStyle>;
}

export function LogoLoader({ testID, logoTestID, style }: LogoLoaderProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const opacity = usePulseValue();
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={t('a11y.loading')}
      accessibilityState={{ busy: true }}
      style={[{ alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Animated.View testID="logo-loader-pulse" importantForAccessibility="no-hide-descendants" style={{ opacity }}>
        <RakhalLogo testID={logoTestID} height={32} width={146} color={colors.foreground} accentColor={colors.primary} />
      </Animated.View>
    </View>
  );
}
