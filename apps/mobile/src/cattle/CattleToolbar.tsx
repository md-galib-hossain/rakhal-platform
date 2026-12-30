/**
 * Animal list action row: search, filters, groups and add as equal icon buttons, right aligned.
 * Search opens leftwards into the free space, so the other three buttons never move. No button is filled:
 * none of these actions is frequent enough to lead the screen.
 *
 * `progress` belongs to the parent, so a header that remounts does not replay the opening.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, TextInput, View, type TextInputInstance } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { useReduceMotion } from '../components/internal/useReduceMotion.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FilterIcon, SearchIcon, UsersIcon } from './CattleIcons.tsx';

const OPEN_MS = 280;
const CLOSE_MS = 200; // leaving is quicker than arriving
const ICON_SIZE = 20;

export interface CattleToolbarProps {
  searchOpen: boolean;
  progress: Animated.Value;
  search: string;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onSearchChange: (text: string) => void;
  onClearSearch: () => void;
  activeFilterCount: number;
  onOpenFilters: () => void;
  groupActive: boolean;
  onOpenGroups: () => void;
  onAddAnimal: () => void;
}

export function CattleToolbar({
  searchOpen,
  progress,
  search,
  onOpenSearch,
  onCloseSearch,
  onSearchChange,
  onClearSearch,
  activeFilterCount,
  onOpenFilters,
  groupActive,
  onOpenGroups,
  onAddAnimal,
}: CattleToolbarProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const reduceMotion = useReduceMotion();
  const size = tokens.touchTarget.min;
  const [slotWidth, setSlotWidth] = useState(0);
  const inputRef = useRef<TextInputInstance | null>(null);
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
    onOpenSearch();
  };

  const close = () => {
    inputRef.current?.blur(); // drop the keyboard before the input goes away
    onCloseSearch();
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
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs + 2 }}>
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
            t('cattle.search.label'),
            'cattle-search-open',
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
                testID="cattle-search"
                accessibilityLabel={t('cattle.search.label')}
                value={search}
                onChangeText={onSearchChange}
                onBlur={() => {
                  if (!search.trim()) onCloseSearch();
                }}
                placeholder={t('cattle.search.placeholder')}
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={{ flex: 1, minWidth: 0, color: colors.foreground, fontSize: 13, paddingVertical: tokens.spacing.xs }}
              />
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={search.length > 0 ? t('cattle.search.clear') : t('cattle.search.close')}
                pressedStyle="overlay"
                onPress={search.length > 0 ? onClearSearch : close}
                testID={search.length > 0 ? 'cattle-search-clear' : 'cattle-search-close'}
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

      <View>
        {button(
          t('cattle.actions.openFilters'),
          'cattle-filters-button',
          onOpenFilters,
          activeFilterCount > 0,
          <FilterIcon size={ICON_SIZE} color={activeFilterCount > 0 ? colors.primary : colors.foreground} />,
        )}
        {activeFilterCount > 0 ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 4,
              right: 4,
              backgroundColor: colors.primary,
              minWidth: 16,
              height: 16,
              borderRadius: tokens.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 3,
            }}
          >
            <Text role="caption" color="primaryForeground" style={{ fontWeight: '700', fontSize: 9, lineHeight: 11 }}>
              {activeFilterCount}
            </Text>
          </View>
        ) : null}
      </View>

      {button(
        t('cattle.actions.openGroups'),
        'cattle-groups-button',
        onOpenGroups,
        groupActive,
        <UsersIcon size={ICON_SIZE} color={groupActive ? colors.primary : colors.foreground} />,
      )}

      {/* Quiet like its neighbours: adding an animal is rare, so it must not pull the eye (LESSONS, galib-11). */}
      {button(
        t('cattle.actions.addAnimal'),
        'cattle-add-animal-btn',
        onAddAnimal,
        false,
        <Glyph name="plus" size={24} color="foreground" />,
      )}
    </View>
  );
}
