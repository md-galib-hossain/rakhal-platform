import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { screen } from '@testing-library/react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { TabButton } from './TabButton.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const more = { key: 'more' as const, labelKey: 'nav.more' as const };

describe('TabButton accessibility state', () => {
  it('reports selected from isFocused by default', async () => {
    await mount(<TabButton tab={more} visible isFocused />);
    expect(screen.getByTestId('tab-more').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('lets `selected` differ from the highlight: open but not the current route', async () => {
    await mount(<TabButton tab={more} visible isFocused selected={false} expanded />);
    expect(screen.getByTestId('tab-more').props.accessibilityState).toMatchObject({ selected: false, expanded: true });
  });
});
