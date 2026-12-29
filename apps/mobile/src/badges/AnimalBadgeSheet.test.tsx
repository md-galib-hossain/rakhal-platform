import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { AnimalBadgeSheet } from './AnimalBadgeSheet.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

const earned = (shown: boolean) => ({
  badges: [{ code: 'TOP_MILKER', earned_at: '2026-03-01T00:00:00.000Z', times: 2, shown }],
});

function server(puts: unknown[], options: { permissions?: string[]; fail?: boolean } = {}): Handler {
  return (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: options.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    if (url.includes('/cattle/c1/badges')) {
      if (method === 'PUT') {
        puts.push(typeof body === 'string' ? JSON.parse(body) : body);
        return options.fail ? 'network' : ok(earned(false));
      }
      return ok(earned(true));
    }
    return ok([]);
  };
}

async function open(handler: Handler, onChanged: () => void = () => {}, locale: 'en' | 'bn' = 'en') {
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <AnimalBadgeSheet visible animal={{ id: 'c1', name: 'Rupa' }} onClose={() => {}} onChanged={onChanged} />
    </h.Tree>,
    { locale },
  );
  await waitFor(() => expect(screen.getByTestId('animal-badge-TOP_MILKER-earned')).toBeTruthy());
}

describe('AnimalBadgeSheet', () => {
  it('shows what was earned, the rest as locked, and saves a hidden badge', async () => {
    const puts: unknown[] = [];
    const onChanged = jest.fn();
    await open(server(puts), onChanged);
    expect(screen.getByText('Earned 2 times', { exact: false })).toBeTruthy();
    expect(screen.getByTestId('animal-badge-HEALTHY_90-locked')).toBeTruthy();
    expect(screen.getAllByText('Not earned yet')).toHaveLength(3);
    const toggle = screen.getByTestId('animal-badge-switch-TOP_MILKER');
    expect(toggle.props.accessibilityLabel).toBe('Show Top milker');
    await fireEvent(toggle, 'valueChange', false);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(puts).toEqual([{ hiddenCodes: ['TOP_MILKER'] }]);
    expect(screen.getByText('Hidden')).toBeTruthy();
  });

  it('keeps the old choice and says so when saving fails', async () => {
    const onChanged = jest.fn();
    await open(server([], { fail: true }), onChanged);
    await fireEvent(screen.getByTestId('animal-badge-switch-TOP_MILKER'), 'valueChange', false);
    await waitFor(() => expect(screen.getByTestId('animal-badge-sheet-error')).toBeTruthy());
    expect(screen.getByText('Shown')).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('has no switch for an account that cannot edit animals', async () => {
    await open(server([], { permissions: ['cattle.read'] }), undefined, 'bn');
    expect(screen.queryByTestId('animal-badge-switch-TOP_MILKER')).toBeNull();
    expect(screen.getByText('দেখানো হচ্ছে')).toBeTruthy();
  });
});
