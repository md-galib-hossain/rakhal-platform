import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { screen } from '@testing-library/react-native';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { FilterChips } from './FilterChips.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

describe('FilterChips', () => {
  it('keeps every label on one line, selected or not, so Bangla does not drop its last word', async () => {
    await mount(
      <FilterChips
        options={[
          { key: 'attention', label: 'নজর দিন', count: '100+' },
          { key: 'heat', label: 'হিটে আছে' },
        ]}
        selected="attention"
        onSelect={() => {}}
        accessibilityLabel="views"
      />,
      { locale: 'bn' },
    );
    expect(screen.getByText('নজর দিন').props.numberOfLines).toBe(1);
    expect(screen.getByText('হিটে আছে').props.numberOfLines).toBe(1);
  });
});
