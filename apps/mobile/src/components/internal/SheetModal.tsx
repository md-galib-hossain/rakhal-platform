/**
 * SheetModal (spec 2.0): the internal bottom sheet ConfirmSheet is built on (promoted to a public BottomSheet in
 * Tranche B). RN core `Modal` (transparent, no native animation, translucent status + navigation bars); the
 * `onRequestClose` prop is the Android back button.
 *
 * - Backdrop: `scrimColor` at 50% (Pressable, hidden from a11y). Sheet: `popover` surface, top corners `radius.lg`,
 *   1px `inputBorder` outline (top and sides) and no shadow (ADR-007), content padded `spacing.lg` with the bottom padded by the safe-area inset (see sheet-motion.ts).
 * - Motion (Animated, native driver, opacity + translateY only): backdrop fade 150ms, sheet slides in 220ms, out 160ms;
 *   under reduce motion every duration is 0 (instant). The Modal stays mounted until the exit finishes.
 * - `expandable` (opt-in, needs `heightFraction`): the grab handle and any `SheetDragArea` drag the sheet up to full
 *   height, back down, or down to close. Tapping the handle toggles the height, so a screen reader can do it too. It
 *   opens at the default height every time. Height cannot use the native driver, so it sits on an inner view.
 * - While `dismissable` is false (busy) the backdrop tap and Android back are ignored.
 * - Focus: on open, screen-reader focus moves to the `SheetTitle` child (AccessibilityInfo.setAccessibilityFocus).
 * - Keyboard: an Android Modal does not resize for it, so the sheet lifts itself by the keyboard height and shrinks to
 *   the room left. Sheets must not add their own keyboard spacer.
 * - Content scrolls when taller than 90% of the screen (200% font scale); do not rely on the sheet growing.
 *
 * SPIKE V-C2 (device): `useSafeAreaInsets()` inside an Android Modal and `navigationBarTranslucent` are implemented per
 * spec and NOT verified on a device; if the inset reads 0 the 16dp minimum in sheetBottomPadding still applies.
 * SPIKE V-C4: `Animated` native driver in Expo Go is likewise unverified (jest only).
 */
import {
  createContext,
  type ComponentRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  findNodeHandle,
  useWindowDimensions,
  type GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, scrimColor, spacing } from '../../theme/tokens.ts';
import { Text } from '../primitives/Text.tsx';
import { useReduceMotion } from './useReduceMotion.ts';
import {
  SHEET_BACKDROP_OPACITY,
  SHEET_DRAG_SLOP,
  SHEET_MAX_HEIGHT_FRACTION,
  dismissAllowed,
  sheetBottomPadding,
  sheetDragFrame,
  sheetDurations,
  sheetReleaseSnap,
} from './sheet-motion.ts';
import { KeyboardScrollView } from './KeyboardRoom.tsx';

/** Delay before moving screen-reader focus, so the Modal's content is attached to the native hierarchy first. */
export const SHEET_FOCUS_DELAY_MS = 100;

type ViewRef = ComponentRef<typeof View>;

const TitleRefContext = createContext<RefObject<ViewRef | null> | null>(null);

const DragContext = createContext<GestureResponderHandlers | null>(null);

/** A part of an `expandable` sheet (its header) that drags it, like the handle. A plain view in any other sheet. */
export function SheetDragArea({ children }: { children: ReactNode }) {
  return (
    <View {...useContext(DragContext)} collapsable={false}>
      {children}
    </View>
  );
}

export interface SheetTitleProps {
  children: string;
}

/** The sheet's heading and the screen-reader focus target on open. Use exactly one per sheet. */
export function SheetTitle({ children }: SheetTitleProps) {
  const ref = useContext(TitleRefContext);
  return (
    <View ref={ref} accessible accessibilityRole="header" testID="sheet-title">
      <Text role="h2" color="popoverForeground">
        {children}
      </Text>
    </View>
  );
}

export interface SheetModalProps {
  visible: boolean;
  /** Back button / backdrop tap. Ignored while `dismissable` is false. */
  onRequestClose: () => void;
  /** Default true. Pass false while a confirm action is busy. */
  dismissable?: boolean;
  children: ReactNode;
  testID?: string;
  /** Default true. Pass false to avoid an outer ScrollView (e.g. for sheets with fixed header and nested scroll). */
  scrollable?: boolean;
  /** Fixed height as a fraction of window height (e.g. 0.78 for consistent tabbed sheets). */
  heightFraction?: number;
  /** Max height as a fraction of window height (default 0.9 / SHEET_MAX_HEIGHT_FRACTION). */
  maxHeightFraction?: number;
  /** Lets the user drag between `heightFraction`, full height and closed. The labels name the handle's two actions. */
  expandable?: { expandLabel: string; collapseLabel: string };
}

export function SheetModal({
  visible,
  onRequestClose,
  dismissable = true,
  children,
  testID,
  scrollable = true,
  heightFraction,
  maxHeightFraction,
  expandable,
}: SheetModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const titleRef = useRef<ViewRef | null>(null);

  const [mounted, setMounted] = useState(visible);
  const [sheetHeight, setSheetHeight] = useState(0);
  const [frameHeight, setFrameHeight] = useState(0);
  const [keyboard, setKeyboard] = useState(0);
  const wasShown = useRef(visible);
  const backdrop = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(visible ? 0 : 1)).current; // 0 = shown, 1 = fully below the screen

  useEffect(() => {
    const d = sheetDurations(reduceMotion);
    if (visible) {
      wasShown.current = true;
      setMounted(true);
      if (d.enter === 0 && d.backdrop === 0) {
        backdrop.setValue(SHEET_BACKDROP_OPACITY);
        slide.setValue(0);
        return;
      }
      const run = Animated.parallel([
        Animated.timing(backdrop, { toValue: SHEET_BACKDROP_OPACITY, duration: d.backdrop, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(slide, { toValue: 0, duration: d.enter, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]);
      run.start();
      return () => run.stop();
    }
    if (!wasShown.current) return; // never opened: nothing to animate out
    wasShown.current = false;
    if (d.exit === 0) {
      backdrop.setValue(0);
      slide.setValue(1);
      setMounted(false);
      return;
    }
    const run = Animated.parallel([
      Animated.timing(backdrop, { toValue: 0, duration: d.exit, easing: Easing.in(Easing.ease), useNativeDriver: true }),
      Animated.timing(slide, { toValue: 1, duration: d.exit, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]);
    run.start(({ finished }) => {
      if (finished) setMounted(false);
    });
    return () => run.stop();
  }, [visible, reduceMotion, backdrop, slide]);

  useEffect(() => {
    if (!mounted) return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
      setKeyboard(0);
    };
  }, [mounted]);

  // Move screen-reader focus to the title once the sheet is open.
  useEffect(() => {
    if (!visible || !mounted) return;
    const timer = setTimeout(() => {
      const handle = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }, SHEET_FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [visible, mounted]);

  const close = useCallback(() => {
    if (dismissAllowed(dismissable)) onRequestClose();
  }, [dismissable, onRequestClose]);

  // Room above the keyboard; the status bar stays clear.
  const room = windowHeight - keyboard - insets.top;
  const limit = (fraction: number) => (keyboard > 0 ? Math.min(windowHeight * fraction, room) : windowHeight * fraction);

  const canDrag = expandable !== undefined && heightFraction !== undefined;
  const baseHeight = limit(heightFraction ?? SHEET_MAX_HEIGHT_FRACTION);
  // Full height comes from the measured frame: on Android the window height already leaves out the system bars, so
  // taking the status bar off it again would stop the sheet short.
  const fullHeight = Math.max((frameHeight || windowHeight) - keyboard - insets.top, baseHeight);

  const [expanded, setExpanded] = useState(false);
  const height = useRef(new Animated.Value(baseHeight)).current;

  const settle = useCallback(
    (full: boolean) => {
      setExpanded(full);
      const toValue = full ? fullHeight : baseHeight;
      const duration = sheetDurations(reduceMotion).enter;
      if (duration === 0) {
        height.setValue(toValue);
        slide.setValue(0);
        return;
      }
      Animated.timing(height, { toValue, duration, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
      Animated.timing(slide, { toValue: 0, duration, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    },
    [fullHeight, baseHeight, reduceMotion, height, slide],
  );

  // The keyboard or a rotation changes both heights.
  useEffect(() => {
    height.setValue(expanded ? fullHeight : baseHeight);
    // `expanded` is left out on purpose: `settle` animates that change.
  }, [fullHeight, baseHeight, height]);

  // The next opening starts at the default height. Waits for the exit so the leaving sheet does not jump.
  useEffect(() => {
    if (mounted) return;
    setExpanded(false);
    height.setValue(baseHeight);
  }, [mounted, baseHeight, height]);

  const onSheetLayout = (event: LayoutChangeEvent) => setSheetHeight(event.nativeEvent.layout.height);
  // Until measured, assume the sheet is a full screen tall so it can never flash on screen before sliding in.
  const travel = sheetHeight > 0 ? sheetHeight : windowHeight;
  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [0, travel] });

  const effectiveMaxHeightFraction =
    maxHeightFraction ?? (heightFraction !== undefined ? heightFraction : SHEET_MAX_HEIGHT_FRACTION);

  // Read through a ref so the responder is created once and never goes stale in the middle of a drag.
  const drag = useRef({ expanded, baseHeight, fullHeight, travel, dismissable, close, settle });
  useEffect(() => {
    drag.current = { expanded, baseHeight, fullHeight, travel, dismissable, close, settle };
  });

  const panHandlers = useMemo(() => {
    if (!canDrag) return null; // other sheets create no responder at all
    const vertical = (_: unknown, g: { dx: number; dy: number }) =>
      Math.abs(g.dy) > SHEET_DRAG_SLOP && Math.abs(g.dy) > Math.abs(g.dx);
    const frame = (dy: number) => {
      const { expanded: full, baseHeight: base, fullHeight: max } = drag.current;
      return sheetDragFrame(full ? max : base, dy, base, max);
    };
    return PanResponder.create({
      // RN's Modal claims every touch nobody else wants, and a view below the responder is never asked again. So the
      // drag area claims at touch start; its buttons are deeper and still get their taps.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: vertical,
      onMoveShouldSetPanResponderCapture: vertical,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        height.stopAnimation();
        slide.stopAnimation();
      },
      onPanResponderMove: (_, g) => {
        const next = frame(g.dy);
        height.setValue(next.height);
        slide.setValue(next.offset / drag.current.travel);
      },
      onPanResponderRelease: (_, g) => {
        const now = drag.current;
        const snap = sheetReleaseSnap({
          ...frame(g.dy),
          velocity: g.vy,
          base: now.baseHeight,
          full: now.fullHeight,
          startedFull: now.expanded,
          dismissable: now.dismissable,
        });
        // Closing leaves the sheet where the finger let go; the exit animation carries on from there.
        if (snap === 'closed') now.close();
        else now.settle(snap === 'full');
      },
      onPanResponderTerminate: () => drag.current.settle(drag.current.expanded),
    }).panHandlers;
  }, [canDrag, height, slide]);

  const surface = (
    <Animated.View
      testID="sheet-surface"
      accessibilityViewIsModal={!canDrag}
      onLayout={canDrag ? undefined : onSheetLayout}
      style={{
        ...(canDrag ? { height } : heightFraction !== undefined ? { height: limit(heightFraction) } : null),
        maxHeight: canDrag ? fullHeight : limit(effectiveMaxHeightFraction),
        backgroundColor: colors.popover,
        borderTopLeftRadius: radius.lg,
        borderTopRightRadius: radius.lg,
        // No shadow (ADR-007): a 1px outline on the top and sides, over the dimmed scrim, separates the sheet.
        borderWidth: 1,
        borderBottomWidth: 0,
        borderColor: colors.inputBorder,
        ...(canDrag ? null : { transform: [{ translateY }] }),
      }}
    >
      {canDrag ? (
        <View {...panHandlers} collapsable={false}>
          <Pressable
            testID="sheet-drag-handle"
            accessibilityRole="button"
            accessibilityLabel={expanded ? expandable.collapseLabel : expandable.expandLabel}
            onPress={() => settle(!expanded)}
            hitSlop={{ top: spacing.md, bottom: spacing.md }}
            style={{ height: spacing.lg + spacing.sm, alignItems: 'center', justifyContent: 'center' }}
          >
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.inputBorder }} />
          </Pressable>
        </View>
      ) : null}
      <TitleRefContext.Provider value={titleRef}>
        <DragContext.Provider value={panHandlers}>
          {scrollable === false ? (
            <View
              testID="sheet-content"
              style={{
                ...(heightFraction !== undefined ? { flex: 1 } : { flexShrink: 1 }),
                paddingTop: canDrag ? 0 : spacing.lg,
                paddingHorizontal: spacing.lg,
                paddingBottom: sheetBottomPadding(insets.bottom),
              }}
            >
              {children}
            </View>
          ) : (
            <KeyboardScrollView
              testID="sheet-content"
              bounces={false}
              style={{ flexGrow: 0 }}
              contentContainerStyle={{
                paddingTop: canDrag ? 0 : spacing.lg,
                paddingHorizontal: spacing.lg,
                paddingBottom: sheetBottomPadding(insets.bottom),
                gap: spacing.md,
              }}
            >
              {children}
            </KeyboardScrollView>
          )}
        </DragContext.Provider>
      </TitleRefContext.Provider>
    </Animated.View>
  );

  return (
    <Modal
      testID={testID ?? 'sheet-modal'}
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <View
        testID="sheet-frame"
        onLayout={canDrag ? (event) => setFrameHeight(event.nativeEvent.layout.height) : undefined}
        style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: keyboard }}
      >
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor, opacity: backdrop }]}
        />
        <Pressable
          testID="sheet-backdrop"
          accessible={false}
          importantForAccessibility="no"
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        {canDrag ? (
          <Animated.View accessibilityViewIsModal onLayout={onSheetLayout} style={{ transform: [{ translateY }] }}>
            {surface}
          </Animated.View>
        ) : (
          surface
        )}
      </View>
    </Modal>
  );
}
