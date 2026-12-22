/**
 * More expansion: the bottom bar's "More" button grows the bar upward. The bar itself stays on screen and untouched;
 * this panel sits directly above it and slides up out of the bar edge. Items are grouped into areas (Farm work, Business,
 * App), each a header plus a grid of square tiles (icon above label): three columns, two at large font scale so a whole
 * word still fits. The panel scrolls when the areas outgrow the screen. A scrim over the content (not
 * over the bar) closes it on tap, as does Android back. Motion: Animated, native driver, translateY + opacity only; reduce
 * motion makes it instant. Choosing an item closes the panel, then navigates. ADR-007: 1px border and token fills, no shadow.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { sheetDurations, SHEET_BACKDROP_OPACITY } from '../components/internal/sheet-motion.ts';
import { useReduceMotion } from '../components/internal/useReduceMotion.ts';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { scrimColor } from '../theme/tokens.ts';
import { visibleMoreGroups, type MoreItem } from './nav-config.ts';
import { renderTabIcon } from './TabButton.tsx';

/** The panel never takes more than this share of the window height; beyond it the areas scroll. */
const MAX_PANEL_FRACTION = 0.7;
/** Tiles per row: three normally, two when the system font is large (stacked). */
const COLUMNS = 3;
const STACKED_COLUMNS = 2;

export interface MoreExpansionProps {
  open: boolean;
  /** Height of the bar below the panel; the panel and scrim stop at its top edge. */
  barHeight: number;
  pathname: string;
  onClose: () => void;
}

export function MoreExpansion({ open, barHeight, pathname, onClose }: MoreExpansionProps) {
  const { permissions } = useAuth();
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const reduceMotion = useReduceMotion();
  const groups = visibleMoreGroups(permissions);
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const columns = shouldStack(fontScale) ? STACKED_COLUMNS : COLUMNS;
  const [gridWidth, setGridWidth] = useState(0);

  const [mounted, setMounted] = useState(open);
  const [panelHeight, setPanelHeight] = useState(0);
  const progress = useRef(new Animated.Value(open ? 1 : 0)).current; // 0 = tucked into the bar, 1 = expanded
  const wasOpen = useRef(open);

  useEffect(() => {
    const d = sheetDurations(reduceMotion);
    if (open) {
      wasOpen.current = true;
      setMounted(true);
      if (d.enter === 0) {
        progress.setValue(1);
        return;
      }
      const run = Animated.timing(progress, {
        toValue: 1,
        duration: d.enter,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      });
      run.start();
      return () => run.stop();
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    if (d.exit === 0) {
      progress.setValue(0);
      setMounted(false);
      return;
    }
    const run = Animated.timing(progress, {
      toValue: 0,
      duration: d.exit,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    run.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => run.stop();
  }, [open, reduceMotion, progress]);

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [open, onClose]);

  const choose = useCallback(
    (item: MoreItem) => {
      onClose();
      router.push(item.href);
    },
    [onClose],
  );

  if (!mounted) return null;

  // Until measured, assume one bar-height of travel so the panel can never flash fully visible before sliding.
  const travel = panelHeight > 0 ? panelHeight : barHeight;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [travel, 0] });
  const scrimOpacity = progress.interpolate({ inputRange: [0, 1], outputRange: [0, SHEET_BACKDROP_OPACITY] });
  const onPanelLayout = (event: LayoutChangeEvent) => setPanelHeight(event.nativeEvent.layout.height);

  return (
    // Ends exactly at the top edge of the bar (bottom = barHeight) and clips, so the panel emerges from the bar.
    <View
      testID="more-expansion"
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: barHeight, overflow: 'hidden', justifyContent: 'flex-end' }}
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor, opacity: scrimOpacity }]}
      />
      <Pressable
        testID="more-expansion-scrim"
        accessible={false}
        importantForAccessibility="no"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        testID="more-expansion-panel"
        onLayout={onPanelLayout}
        style={{
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          maxHeight: windowHeight * MAX_PANEL_FRACTION,
          transform: [{ translateY }],
        }}
      >
        <View
          testID="more-expansion-handle"
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={{
            alignSelf: 'center',
            width: 36,
            height: 4,
            marginTop: tokens.spacing.sm,
            borderRadius: 2,
            backgroundColor: colors.border,
          }}
        />
        <ScrollView
          contentContainerStyle={{ padding: tokens.spacing.lg, gap: tokens.spacing.xl }}
          showsVerticalScrollIndicator={false}
        >
          {groups.map((group) => (
            <View key={group.key} testID={`more-group-${group.key}`} style={{ gap: tokens.spacing.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                <Text role="caption" color="mutedForeground" accessibilityRole="header">
                  {t(group.labelKey)}
                </Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
              </View>
              <View
                onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
                style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}
              >
                {group.items.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  // Measured so the tiles fill the row exactly; before the first layout, tiles are hidden to avoid a jump.
                  const tileWidth = gridWidth > 0 ? Math.floor((gridWidth - tokens.spacing.sm * (columns - 1)) / columns) : 0;
                  return (
                    <PressableSurface
                      key={item.key}
                      testID={`more-menu-${item.key}`}
                      accessibilityRole="button"
                      accessibilityLabel={t(item.labelKey)}
                      accessibilityState={{ selected: active }}
                      pressedStyle="overlay"
                      onPress={() => choose(item)}
                      style={{
                        width: tileWidth,
                        opacity: tileWidth > 0 ? 1 : 0,
                        minHeight: tokens.touchTarget.primary * 1.75,
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: tokens.spacing.sm,
                        paddingVertical: tokens.spacing.md,
                        paddingHorizontal: tokens.spacing.xs,
                        borderWidth: 1,
                        borderColor: active ? colors.primaryEdge : colors.border,
                        borderRadius: tokens.radius.lg,
                        backgroundColor: active ? colors.successTint : colors.muted,
                      }}
                    >
                      <View
                        style={{
                          width: 52,
                          height: 52,
                          borderRadius: tokens.radius.lg,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderWidth: 1,
                          borderColor: active ? colors.primaryEdge : colors.border,
                          backgroundColor: colors.card,
                        }}
                      >
                        {renderTabIcon(item.key, active ? colors.primaryText : colors.mutedForeground, active, 28)}
                      </View>
                      <Text
                        role="caption"
                        color={active ? 'primaryText' : 'foreground'}
                        style={{ textAlign: 'center', alignSelf: 'stretch' }}
                      >
                        {t(item.labelKey)}
                      </Text>
                    </PressableSurface>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      </Animated.View>
    </View>
  );
}
