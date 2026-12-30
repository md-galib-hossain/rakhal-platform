/**
 * The action row of a list page: an optional search, then equal 48dp icon buttons, all right aligned.
 * Search opens leftwards into the free space, so the buttons never move. No button is filled: none of these
 * actions is frequent enough to lead the screen (LESSONS, T-20261230-galib-11).
 *
 * The open state comes from `useToolbarSearch` in the page: some lists remount their header when they
 * switch to the empty state, and state kept here would be lost.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, TextInput, View, type TextInputInstance } from 'react-native';
import { Glyph } from '../internal/Glyph.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { useReduceMotion } from '../internal/useReduceMotion.ts';
import { Text } from '../primitives/Text.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { FilterIcon, SearchIcon, UsersIcon } from '../../cattle/CattleIcons.tsx';

const OPEN_MS = 280;
const CLOSE_MS = 200; // leaving is quicker than arriving
const ICON_SIZE = 20;

/** `value` is the text already in the box: a page that restores a search starts with it open. */
export function useToolbarSearch(value = '') {
  const [open, setOpen] = useState(() => value !== '');
  const [progress] = useState(() => new Animated.Value(value !== '' ? 1 : 0));
  return { open, setOpen, progress };
}

export interface ToolbarSearch {
  state: ReturnType<typeof useToolbarSearch>;
  value: string;
  onChange: (text: string) => void;
  onClear: () => void;
  placeholder: string;
  /** Names the closed button and the input. */
  label: string;
  /** The input. The buttons are `<testID>-open`, `-clear` and `-close`. */
  testID: string;
}

export interface ToolbarAction {
  icon: 'filter' | 'groups' | 'add' | 'info';
  label: string;
  testID: string;
  onPress: () => void;
  active?: boolean;
  /** A count, or `true` for a plain dot. */
  badge?: string | true | null;
  badgeTestID?: string;
}

export interface ListToolbarProps {
  search?: ToolbarSearch | null;
  /** A falsy entry is skipped, so a page can write `canCreate && {...}`. */
  actions?: readonly (ToolbarAction | false | null | undefined)[];
  /** A control with its own text (a date pill), placed after the search. */
  trailing?: ReactNode;
}

export function ListToolbar({ search, actions = [], trailing }: ListToolbarProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const reduceMotion = useReduceMotion();
  const size = tokens.touchTarget.min;
  const [slotWidth, setSlotWidth] = useState(0);
  const inputRef = useRef<TextInputInstance | null>(null);
  const searchOpen = search?.state.open ?? false;
  const fallback = useState(() => new Animated.Value(0))[0];
  const progress = search?.state.progress ?? fallback;
  // The input stays on screen until the closing animation ends.
  const [rendered, setRendered] = useState(searchOpen);
  if (searchOpen && !rendered) setRendered(true);
  // Focus only when the user opens the search, not when the header remounts with it already open.
  const focusRequested = useRef(false);

  // Focus after the input has opened: Android shows no keyboard for an input focused at zero width.
  useEffect(() => {
    if (!searchOpen || !focusRequested.current) return undefined;
    const timer = setTimeout(() => {
      focusRequested.current = false;
      inputRef.current?.focus();
    }, OPEN_MS);
    return () => clearTimeout(timer);
  }, [searchOpen]);

  // Native driver: the list re-renders when the search opens, and a JS-driven animation skipped to its end.
  useEffect(() => {
    const animation = Animated.timing(progress, {
      toValue: searchOpen ? 1 : 0,
      duration: reduceMotion ? 0 : searchOpen ? OPEN_MS : CLOSE_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished && !searchOpen) setRendered(false);
    });
    return () => animation.stop();
  }, [searchOpen, progress, reduceMotion]);

  const open = () => {
    focusRequested.current = true;
    search?.state.setOpen(true);
  };

  const close = () => {
    inputRef.current?.blur(); // drop the keyboard before the input goes away
    search?.state.setOpen(false);
  };

  const square = (active: boolean) => ({
    width: size,
    height: size,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    borderRadius: tokens.radius.md,
    borderWidth: 1,
    borderColor: active ? colors.primaryEdge : colors.border,
    backgroundColor: active ? colors.successTint : colors.card,
  });

  const button = (label: string, testID: string, onPress: () => void, active: boolean, icon: ReactNode) => (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={square(active)}
    >
      {icon}
    </PressableSurface>
  );

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: tokens.spacing.xs + 2 }}>
      {search ? (
        <View
          onLayout={(e) => setSlotWidth(e.nativeEvent.layout.width)}
          style={{ flex: 1, minWidth: size, alignItems: 'flex-end' }}
        >
          {/* Always here, under the box: the list re-renders late, so a button swapped in after closing lags behind. */}
          <Animated.View
            pointerEvents={searchOpen ? 'none' : 'auto'}
            accessibilityElementsHidden={searchOpen}
            importantForAccessibility={searchOpen ? 'no-hide-descendants' : 'auto'}
            style={{ opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [1, 0, 0] }) }}
          >
            {button(
              search.label,
              `${search.testID}-open`,
              open,
              false,
              <SearchIcon size={ICON_SIZE} color={colors.foreground} />,
            )}
          </Animated.View>
          {rendered ? (
            // A full-width box slides out from under the next button and is clipped to the slot: width cannot
            // run on the native driver, position can.
            <Animated.View
              pointerEvents={searchOpen ? 'auto' : 'none'}
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                left: 0,
                height: size,
                overflow: 'hidden',
                borderRadius: tokens.radius.md,
                opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
              }}
            >
              <Animated.View
                style={{
                  width: '100%',
                  height: size,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingLeft: tokens.spacing.sm,
                  borderRadius: tokens.radius.md,
                  backgroundColor: colors.card,
                  gap: tokens.spacing.xs,
                  transform: [
                    {
                      translateX: progress.interpolate({
                        inputRange: [0, 1],
                        outputRange: [Math.max(0, slotWidth - size), 0],
                      }),
                    },
                  ],
                }}
              >
                {/* The border is drawn on top, so the close button inside keeps the full 48dp. */}
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: 0,
                    bottom: 0,
                    left: 0,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: tokens.radius.md,
                  }}
                />
                <SearchIcon size={16} color={colors.mutedForeground} />
                <TextInput
                  ref={inputRef}
                  testID={search.testID}
                  accessibilityLabel={search.label}
                  value={search.value}
                  onChangeText={search.onChange}
                  onBlur={() => {
                    if (!search.value.trim()) search.state.setOpen(false);
                  }}
                  placeholder={search.placeholder}
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: 13, paddingVertical: tokens.spacing.xs }}
                />
                <PressableSurface
                  accessibilityRole="button"
                  accessibilityLabel={search.value.length > 0 ? t('cattle.search.clear') : t('cattle.search.close')}
                  pressedStyle="overlay"
                  onPress={search.value.length > 0 ? search.onClear : close}
                  testID={search.value.length > 0 ? `${search.testID}-clear` : `${search.testID}-close`}
                  style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Glyph name="close" size={16} color="mutedForeground" />
                </PressableSurface>
              </Animated.View>
              {/* Right edge that stays put, so the box looks closed while it slides. */}
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  width: size,
                  borderWidth: 1,
                  borderLeftWidth: 0,
                  borderColor: colors.border,
                  borderTopRightRadius: tokens.radius.md,
                  borderBottomRightRadius: tokens.radius.md,
                }}
              />
            </Animated.View>
          ) : null}
        </View>
      ) : null}

      {trailing}

      {actions.map((action) => {
        if (!action) return null;
        const color = action.active ? colors.primary : colors.foreground;
        return (
          <View key={action.testID}>
            {button(
              action.label,
              action.testID,
              action.onPress,
              action.active ?? false,
              <>
                {action.icon === 'add' ? (
                  <Glyph name="plus" size={24} color="foreground" />
                ) : action.icon === 'info' ? (
                  <Glyph name="info" size={20} color="foreground" />
                ) : action.icon === 'filter' ? (
                  <FilterIcon size={ICON_SIZE} color={color} />
                ) : (
                  <UsersIcon size={ICON_SIZE} color={color} />
                )}
                {action.badge ? (
                  <View
                    pointerEvents="none"
                    testID={action.badgeTestID}
                    style={{
                      position: 'absolute',
                      top: action.badge === true ? 8 : 4,
                      right: action.badge === true ? 8 : 4,
                      backgroundColor: colors.primary,
                      minWidth: action.badge === true ? 6 : 16,
                      height: action.badge === true ? 6 : 16,
                      borderRadius: tokens.radius.full,
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingHorizontal: action.badge === true ? 0 : 3,
                    }}
                  >
                    {action.badge === true ? null : (
                      <Text role="caption" color="primaryForeground" style={{ fontWeight: '700', fontSize: 9, lineHeight: 11 }}>
                        {action.badge}
                      </Text>
                    )}
                  </View>
                ) : null}
              </>,
            )}
          </View>
        );
      })}
    </View>
  );
}
