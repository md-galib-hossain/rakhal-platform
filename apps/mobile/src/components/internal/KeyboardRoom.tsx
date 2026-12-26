/**
 * Android draws edge to edge, so the window does not shrink for the keyboard and a focused input near the bottom of a
 * page stays behind it. KeyboardRoom measures how much of itself the keyboard covers and pads by that much; the scroll
 * view inside shrinks and KeyboardScrollView (or useScrollToFocused for a list) puts the focused input just above the
 * keyboard. Bottom sheets lift themselves in SheetModal.
 */
import { useEffect, useImperativeHandle, useRef, useState, type ComponentRef, type Ref, type RefObject } from 'react';
import { Keyboard, ScrollView, TextInput, View, type ScrollViewInstance, type ScrollViewProps, type ViewProps } from 'react-native';
import { spacing } from '../../theme/tokens.ts';

export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOpen(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return open;
}

/** Long enough for the room above to have shrunk the list and for Android's own smaller scroll to have run first. */
const SETTLE_MS = 350;

/** Room left under the focused input, so the border of its box stays in view. */
const BELOW_INPUT = spacing.lg;

/**
 * How far to scroll so the input ends just above the bottom of what can still be seen of the list: its own bottom edge
 * or the top of the keyboard, whichever is higher.
 */
export function focusedScrollOffset(inputBottom: number, listTop: number, listHeight: number, keyboardTop: number): number {
  const visible = Math.min(listTop + listHeight, keyboardTop) - listTop;
  return Math.max(0, inputBottom - visible + BELOW_INPUT);
}

type ScrollHost = { getScrollResponder: () => unknown };

/**
 * Keeps the focused input just above the keyboard. Pass the ref of a FlatList or SectionList; for a plain scroll view
 * use KeyboardScrollView. An input that is not inside this list is left alone.
 */
export function useScrollToFocused(list: RefObject<ScrollHost | null>) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      const keyboardTop = e.endCoordinates.screenY;
      timer = setTimeout(() => {
        const scroll = list.current?.getScrollResponder() as ScrollViewInstance | null | undefined;
        const input = TextInput.State.currentlyFocusedInput();
        const content = scroll?.getInnerViewRef();
        if (!scroll || !input || !content) return;
        input.measureLayout(
          content,
          (_left, top, _width, height) => {
            scroll.getNativeScrollRef()?.measure((_x, _y, _w, listHeight, _pageX, listTop) => {
              scroll.scrollTo({ y: focusedScrollOffset(top + height, listTop, listHeight, keyboardTop), animated: true });
            });
          },
          () => {},
        );
      }, SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      shown.remove();
    };
  }, [list]);
}

/** A ScrollView for anything that holds inputs. */
export function KeyboardScrollView({ ref, ...props }: ScrollViewProps & { ref?: Ref<ScrollViewInstance> }) {
  const own = useRef<ScrollViewInstance>(null);
  useImperativeHandle(ref, () => own.current as ScrollViewInstance, []);
  useScrollToFocused(own);
  return <ScrollView ref={own} {...props} />;
}

export function KeyboardRoom({ style, children, ...rest }: ViewProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      // `measure`, not `measureInWindow`: on Android the latter leaves out the status bar, the keyboard's screenY does not.
      ref.current?.measure((_x, _y, _width, height, _pageX, pageY) => setCovered(Math.max(0, pageY + height - e.endCoordinates.screenY)));
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setCovered(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return (
    <View ref={ref} collapsable={false} {...rest} style={[{ flex: 1 }, style, { paddingBottom: covered }]}>
      {children}
    </View>
  );
}
