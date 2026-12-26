/**
 * Android draws edge to edge, so the window does not shrink for the keyboard and a focused input near the bottom of a
 * page stays behind it. KeyboardRoom measures how much of itself the keyboard covers and pads by that much; the scroll
 * view inside shrinks and Android scrolls the focused input back into view. Bottom sheets do this in SheetModal.
 */
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, TextInput, View, type ScrollViewInstance, type ViewProps } from 'react-native';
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

/** Long enough for the room above to have shrunk the list. */
const SETTLE_MS = 100;

/**
 * Android does not reliably scroll a list to the focused input when the list shrinks, so ask for it. Pass the ref of a
 * ScrollView, FlatList or SectionList that sits inside a KeyboardRoom.
 */
export function useScrollToFocused(list: RefObject<{ getScrollResponder: () => unknown } | null>) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      timer = setTimeout(() => {
        const scroll = list.current?.getScrollResponder() as ScrollViewInstance | null | undefined;
        const input = TextInput.State.currentlyFocusedInput();
        if (!scroll || !input) return;
        scroll.getNativeScrollRef()?.measure((_x, _y, _width, _height, _pageX, pageY) => {
          scroll.scrollResponderScrollNativeHandleToKeyboard(input, pageY + spacing.xl, true);
        });
      }, SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      shown.remove();
    };
  }, [list]);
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
