/**
 * SearchField: the search box the Animal and Milk lists use (magnifier, borderless input on a `card` fill with a 1px
 * border, a clear button once there is text). One shared piece so every list searches the same way (LESSONS: reuse the
 * existing control, do not build a second one). Height is the 48dp touch target. Controlled by the caller. It sizes to its parent's width and never grows tall: in a row, wrap it in a `flex: 1` View.
 */
import { TextInput, View } from 'react-native';
import { SearchIcon } from '../../cattle/CattleIcons.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { Glyph } from '../internal/Glyph.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';

export interface SearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  testID?: string;
  /** Defaults to the placeholder. */
  accessibilityLabel?: string;
}

export function SearchField({ value, onChangeText, placeholder, testID, accessibilityLabel }: SearchFieldProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: tokens.touchTarget.min,
        paddingLeft: tokens.spacing.sm,
        paddingRight: tokens.spacing.xs,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.md,
        gap: tokens.spacing.xs,
      }}
    >
      <SearchIcon size={16} color={colors.mutedForeground} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        accessibilityLabel={accessibilityLabel ?? placeholder}
        placeholderTextColor={colors.mutedForeground}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: 13, paddingVertical: tokens.spacing.xs }}
      />
      {value.length > 0 ? (
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('common.clear')}
          pressedStyle="overlay"
          onPress={() => onChangeText('')}
          testID={testID ? `${testID}-clear` : undefined}
          style={{ width: 32, height: 32, borderRadius: tokens.radius.full, alignItems: 'center', justifyContent: 'center' }}
        >
          <Glyph name="close" size={16} color="mutedForeground" />
        </PressableSurface>
      ) : null}
    </View>
  );
}
