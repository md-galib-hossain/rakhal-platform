/**
 * More expansion: the bottom bar's "More" button grows the bar upward. The bar itself stays on screen and untouched;
 * this panel sits directly above it, holds the remaining navigation items in the SAME item size and 5-column grid as
 * the bar (it reuses `TabButton`), and slides up out of the bar edge. A scrim over the content (not over the bar)
 * closes it on tap, as does Android back. Motion: Animated, native driver, translateY + opacity only; reduce motion
 * makes it instant. Choosing an item closes the panel, then navigates. ADR-007: 1px border and token fills, no shadow.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { sheetDurations, SHEET_BACKDROP_OPACITY } from '../components/internal/sheet-motion.ts';
import { useReduceMotion } from '../components/internal/useReduceMotion.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { scrimColor } from '../theme/tokens.ts';
import { visibleMoreItems, type MoreItem } from './nav-config.ts';
import { TabButton } from './TabButton.tsx';

/** The bar has five columns; panel items use the same column width so sizes match. */
const COLUMN_WIDTH = '20%';
/** Stacked (large font scale): two wide columns, so a whole word like "Inventory" fits at full size. */
const STACKED_COLUMN_WIDTH = '50%';

export interface MoreExpansionProps {
  open: boolean;
  /** Height of the bar below the panel; the panel and scrim stop at its top edge. */
  barHeight: number;
  pathname: string;
  onClose: () => void;
}

export function MoreExpansion({ open, barHeight, pathname, onClose }: MoreExpansionProps) {
  const { permissions } = useAuth();
  const { colors } = useTheme();
  const reduceMotion = useReduceMotion();
  const items = visibleMoreItems(permissions);
  const stacked = shouldStack(useWindowDimensions().fontScale);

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
          flexDirection: 'row',
          flexWrap: 'wrap',
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          transform: [{ translateY }],
        }}
      >
        {items.map((item) => (
          <View key={item.key} testID={`more-column-${item.key}`} style={{ width: stacked ? STACKED_COLUMN_WIDTH : COLUMN_WIDTH }}>
            <TabButton
              tab={{ key: item.key, labelKey: item.labelKey }}
              testID={`more-menu-${item.key}`}
              visible
              isFocused={pathname === item.href || pathname.startsWith(`${item.href}/`)}
              onPress={() => choose(item)}
            />
          </View>
        ))}
      </Animated.View>
    </View>
  );
}
