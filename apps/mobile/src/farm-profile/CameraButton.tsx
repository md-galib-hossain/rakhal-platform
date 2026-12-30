/**
 * The "change this picture" button that sits on the picture itself: a small translucent disc with a camera, inside a
 * full 48dp touch target. The disc is dark with a white glyph in both themes, because it lies over a photo.
 */
import { ActivityIndicator, View, type ViewStyle } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, scrimColor, touchTarget } from '../theme/tokens.ts';

const DISC = 36;

export function CameraButton({
  accessibilityLabel,
  onPress,
  loading,
  disabled,
  style,
  testID,
}: {
  accessibilityLabel: string;
  onPress: () => void;
  loading: boolean;
  disabled: boolean;
  style: ViewStyle;
  testID: string;
}) {
  const { colors } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      pressedStyle="overlay"
      disabled={disabled}
      busy={loading}
      onPress={onPress}
      testID={testID}
      style={[
        { position: 'absolute', width: touchTarget.min, height: touchTarget.min, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
        style,
      ]}
    >
      {/* Dimmed while the other picture uploads; this one's own spinner stays at full strength. */}
      <View style={{ width: DISC, height: DISC, alignItems: 'center', justifyContent: 'center', opacity: disabled && !loading ? 0.5 : 1 }}>
        <View style={{ position: 'absolute', width: DISC, height: DISC, borderRadius: DISC / 2, backgroundColor: scrimColor, opacity: 0.55 }} />
        {loading ? <ActivityIndicator size="small" color={colors.sidebarForeground} /> : <Glyph name="camera" size={20} color="sidebarForeground" />}
      </View>
    </PressableSurface>
  );
}
