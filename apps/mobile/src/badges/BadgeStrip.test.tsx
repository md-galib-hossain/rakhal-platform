import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { screen } from '@testing-library/react-native';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { BadgeStrip } from './BadgeStrip.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

describe('BadgeStrip repeat count', () => {
  it('shows and reads a count only for a repeated badge', async () => {
    await mount(<BadgeStrip testID="strip" codes={['TOP_MILKER', 'HEALTHY_90']} times={{ TOP_MILKER: 2 }} />, { locale: 'en' });
    expect(screen.getByText('×2')).toBeTruthy();
    expect(screen.queryByTestId('badge-count-HEALTHY_90')).toBeNull();
    expect(screen.getByTestId('strip').props.accessibilityLabel).toBe('Badges: Top milker (Earned 2 times), 90 days healthy');
  });

  it('reads the count in Bangla', async () => {
    await mount(<BadgeStrip testID="strip" codes={['TOP_MILKER']} times={{ TOP_MILKER: 3 }} />, { locale: 'bn' });
    expect(screen.getByTestId('strip').props.accessibilityLabel).toContain('বার পেয়েছেন');
  });
});
