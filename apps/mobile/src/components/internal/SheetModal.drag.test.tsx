/** An `expandable` sheet: default height, drag up to full, drag down to default or closed. */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Dimensions, PanResponder, StyleSheet, type PanResponderCallbacks } from 'react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { Text } from '../primitives/Text.tsx';
import { SheetModal } from './SheetModal.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));

let responder: PanResponderCallbacks;

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const create = PanResponder.create;
  jest.spyOn(PanResponder, 'create').mockImplementation((config) => {
    responder = config;
    return create(config);
  });
});

afterEach(() => {
  restoreMount();
  jest.restoreAllMocks();
});

const { height: windowHeight } = Dimensions.get('window');
const BASE = windowHeight * 0.78;
const FULL = windowHeight - 24;

const surfaceHeight = () =>
  StyleSheet.flatten(screen.getByTestId('sheet-surface', { includeHiddenElements: true }).props.style).height as number;

async function open(onRequestClose = jest.fn()) {
  await mount(
    <SheetModal
      visible
      onRequestClose={onRequestClose}
      scrollable={false}
      heightFraction={0.78}
      expandable={{ expandLabel: 'Expand', collapseLabel: 'Shrink' }}
    >
      <Text role="body" color="foreground">
        body
      </Text>
    </SheetModal>,
  );
  return onRequestClose;
}

async function swipe(dy: number, vy = 0) {
  const gesture = { dx: 0, dy, vx: 0, vy } as never;
  await act(async () => {
    responder.onPanResponderGrant!({} as never, gesture);
    responder.onPanResponderMove!({} as never, gesture);
    responder.onPanResponderRelease!({} as never, gesture);
  });
}

it('opens at the default height, expands on drag up and returns on drag down', async () => {
  const onClose = await open();
  expect(surfaceHeight()).toBeCloseTo(BASE);

  await swipe(-(FULL - BASE));
  expect(surfaceHeight()).toBeCloseTo(FULL);
  expect(screen.getByLabelText('Shrink')).toBeTruthy();

  await swipe(FULL - BASE);
  expect(surfaceHeight()).toBeCloseTo(BASE);
  expect(onClose).not.toHaveBeenCalled();
});

it('closes when dragged far below the default height', async () => {
  const onClose = await open();
  await swipe(300);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('toggles the height from the handle, for screen-reader users', async () => {
  await open();
  await fireEvent.press(screen.getByLabelText('Expand'));
  expect(surfaceHeight()).toBeCloseTo(FULL);
  await fireEvent.press(screen.getByLabelText('Shrink'));
  expect(surfaceHeight()).toBeCloseTo(BASE);
});

it('takes the touch at the start, or the Modal keeps it and no drag ever reaches the sheet', async () => {
  await open();
  expect(responder.onStartShouldSetPanResponder!({} as never, {} as never)).toBe(true);
});

it('claims vertical moves from its buttons only, so horizontal swipes pass through', async () => {
  await open();
  const claims = (dx: number, dy: number) =>
    responder.onMoveShouldSetPanResponder!({} as never, { dx, dy } as never);
  expect(claims(0, 3)).toBe(false);
  expect(claims(40, 10)).toBe(false);
  expect(claims(2, -20)).toBe(true);
});

it('gives the handle a 48dp box: Android clips hitSlop at the parent, so it cannot make up the size', async () => {
  await open();
  expect(StyleSheet.flatten(screen.getByTestId('sheet-drag-handle').props.style).height).toBeGreaterThanOrEqual(48);
});
