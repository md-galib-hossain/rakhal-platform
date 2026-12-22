/**
 * More expansion: the bottom bar's "More" button grows the bar upward. The bar itself stays on screen and untouched;
 * this panel sits directly above it and slides up out of the bar edge. Items are grouped into areas (Farm work, Business,
 * App), each a header plus a bordered card of full-width rows (icon tile, label, chevron), so long labels and a 200% font
 * scale never wrap in a narrow column. The panel scrolls when the areas outgrow the screen. A scrim over the content (not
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
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { scrimColor } from '../theme/tokens.ts';
import { visibleMoreGroups, type MoreItem } from './nav-config.ts';
import { renderTabIcon } from './TabButton.tsx';

/** The panel never takes more than this share of the window height; beyond it the areas scroll. */
const MAX_PANEL_FRACTION = 0.7;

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
  const windowHeight = useWindowDimensions().height;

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
          backgroundColor: colors.background,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          maxHeight: windowHeight * MAX_PANEL_FRACTION,
          transform: [{ translateY }],
        }}
      >
        <ScrollView
          contentContainerStyle={{ padding: tokens.spacing.lg, gap: tokens.spacing.lg }}
          showsVerticalScrollIndicator={false}
        >
          {groups.map((group) => (
            <View key={group.key} testID={`more-group-${group.key}`} style={{ gap: tokens.spacing.sm }}>
              <Text role="caption" color="mutedForeground" accessibilityRole="header" style={{ paddingHorizontal: tokens.spacing.xs }}>
                {t(group.labelKey)}
              </Text>
              <View
                style={{
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: tokens.radius.lg,
                  overflow: 'hidden',
                }}
              >
                {group.items.map((item, index) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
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
                        minHeight: tokens.touchTarget.primary,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: tokens.spacing.md,
                        paddingVertical: tokens.spacing.sm,
                        paddingHorizontal: tokens.spacing.md,
                        borderTopWidth: index === 0 ? 0 : 1,
                        borderTopColor: colors.border,
                        backgroundColor: active ? colors.successTint : 'transparent',
                      }}
                    >
                      <View
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: tokens.radius.md,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: active ? colors.card : colors.muted,
                        }}
                      >
                        {renderTabIcon(item.key, active ? colors.primaryText : colors.mutedForeground, active)}
                      </View>
                      <Text role="body" color={active ? 'primaryText' : 'foreground'} style={{ flex: 1 }}>
                        {t(item.labelKey)}
                      </Text>
                      <Text role="body" color="mutedForeground" accessible={false} importantForAccessibility="no">
                        ›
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
