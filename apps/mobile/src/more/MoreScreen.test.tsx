import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import More from '../../app/(tabs)/more.tsx';
import { ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() } }));

afterEach(restoreMount);

async function open(
  locale: 'en' | 'bn' = 'en',
  options?: {
    permissions?: string[];
    sessionConfig?: Record<string, boolean>;
    fontScale?: number;
  },
) {
  const perms = options?.permissions ?? ['*'];
  const sessionConfig = options?.sessionConfig ?? {
    morning: true,
    noon: true,
    evening: true,
    night: true,
  };
  const handler: Handler = (url, _body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
    if (url.includes('/milk/log')) return ok({ sessionConfig, entries: [] });
    if (url.includes('/settings/modules/milk-sessions') && method === 'PATCH') return ok({ ok: true });
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <More />
    </h.Tree>,
    { locale, fontScale: options?.fontScale },
  );
  await waitFor(() => expect(h.sync().ready).toBe(true));
  return h;
}

describe('MoreScreen: language settings', () => {
  it('renders the language section card with বাং and EN toggles', async () => {
    await open('en');
    expect(screen.getByTestId('more-language-section')).toBeTruthy();
    expect(screen.getByTestId('more-language-bn')).toBeTruthy();
    expect(screen.getByTestId('more-language-en')).toBeTruthy();
  });

  it('reflects active and resting state based on current locale and allows switching', async () => {
    await open('bn');
    const bnBtn = screen.getByTestId('more-language-bn');
    const enBtn = screen.getByTestId('more-language-en');

    expect(bnBtn.props.accessibilityState).toMatchObject({ selected: true });
    expect(enBtn.props.accessibilityState).toMatchObject({ selected: false });

    await act(async () => {
      fireEvent.press(enBtn);
    });

    expect(enBtn.props.accessibilityState).toMatchObject({ selected: true });
    expect(bnBtn.props.accessibilityState).toMatchObject({ selected: false });

    await act(async () => {
      fireEvent.press(bnBtn);
    });

    expect(bnBtn.props.accessibilityState).toMatchObject({ selected: true });
    expect(enBtn.props.accessibilityState).toMatchObject({ selected: false });
  });
});

describe('MoreScreen: theme settings', () => {
  it.each([
    ['en', ['System', 'Light', 'Dark']],
    ['bn', ['সিস্টেম', 'হালকা', 'গাঢ়']],
  ] as const)('reads each theme button by name (%s)', async (locale, labels) => {
    await open(locale);
    const ids = ['system', 'light', 'dark'];
    ids.forEach((id, i) => {
      const button = screen.getByTestId(`more-theme-${id}`);
      expect(button.props.accessibilityRole).toBe('button');
      expect(button.props.accessibilityLabel).toBe(labels[i]);
    });
  });

  it('starts on system and switches the selection to dark and back to light', async () => {
    await open('en');
    const system = screen.getByTestId('more-theme-system');
    const light = screen.getByTestId('more-theme-light');
    const dark = screen.getByTestId('more-theme-dark');
    expect(system.props.accessibilityState).toMatchObject({ selected: true });

    await act(async () => {
      fireEvent.press(dark);
    });
    expect(dark.props.accessibilityState).toMatchObject({ selected: true });
    expect(system.props.accessibilityState).toMatchObject({ selected: false });

    await act(async () => {
      fireEvent.press(light);
    });
    expect(light.props.accessibilityState).toMatchObject({ selected: true });
    expect(dark.props.accessibilityState).toMatchObject({ selected: false });
  });
});

describe('MoreScreen: navigation lives in the bottom bar expansion', () => {
  it('has no Tasks or Feeding rows (they are in the More expansion)', async () => {
    await open('en', { permissions: ['*'] });
    await screen.findByTestId('screen-more');
    expect(screen.queryByTestId('more-tasks-row')).toBeNull();
    expect(screen.queryByTestId('more-feed-row')).toBeNull();
  });
});

describe('MoreScreen: milking sessions settings', () => {
  it('shows 4 session checkboxes for owner and saves toggled selection via PATCH + offline cache', async () => {
    const h = await open('en', {
      permissions: ['*'],
      sessionConfig: { morning: true, noon: false, evening: true, night: false },
    });

    await waitFor(() => expect(screen.getByTestId('more-milk-sessions-section')).toBeTruthy());

    const morning = screen.getByTestId('more-milk-session-morning');
    const noon = screen.getByTestId('more-milk-session-noon');
    const evening = screen.getByTestId('more-milk-session-evening');
    const night = screen.getByTestId('more-milk-session-night');
    const saveBtn = screen.getByTestId('more-milk-sessions-save');

    await waitFor(() => {
      expect(morning.props.accessibilityState).toMatchObject({ checked: true });
      expect(noon.props.accessibilityState).toMatchObject({ checked: false });
      expect(evening.props.accessibilityState).toMatchObject({ checked: true });
      expect(night.props.accessibilityState).toMatchObject({ checked: false });
    });

    // Save button disabled before any change
    expect(saveBtn.props.accessibilityState).toMatchObject({ disabled: true });

    // Enable noon and disable evening
    await act(async () => {
      fireEvent.press(noon);
      fireEvent.press(evening);
    });

    expect(noon.props.accessibilityState).toMatchObject({ checked: true });
    expect(evening.props.accessibilityState).toMatchObject({ checked: false });
    expect(saveBtn.props.accessibilityState).toMatchObject({ disabled: false });

    await act(async () => {
      fireEvent.press(saveBtn);
    });

    await waitFor(() => {
      const patch = h.writes().find((w) => w.url.endsWith('/settings/modules/milk-sessions') && w.method === 'PATCH');
      expect(patch).toBeTruthy();
      expect(patch?.body).toEqual({ active_sessions: ['morning', 'noon'] });
      expect(screen.getByTestId('more-milk-sessions-feedback')).toBeTruthy();
    });

    const cached = await h.sync().readSessionConfig();
    expect(cached).toEqual({ morning: true, noon: true, evening: false, night: false });
  });

  it('prevents unchecking the last remaining active session', async () => {
    await open('en', {
      permissions: ['settings.milk-sessions-manage'],
      sessionConfig: { morning: true, noon: false, evening: false, night: false },
    });

    await waitFor(() => expect(screen.getByTestId('more-milk-sessions-section')).toBeTruthy());
    const morning = screen.getByTestId('more-milk-session-morning');
    await waitFor(() => expect(morning.props.accessibilityState).toMatchObject({ checked: true }));

    await act(async () => {
      fireEvent.press(morning);
    });

    expect(morning.props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByTestId('more-milk-sessions-feedback')).toBeTruthy();
  });

  it('hides milking sessions section for worker and manager without settings.milk-sessions-manage', async () => {
    await open('en', { permissions: ['milk.read', 'milk.log', 'cattle.*'] });

    await waitFor(() => expect(screen.getByTestId('more-language-section')).toBeTruthy());
    expect(screen.queryByTestId('more-milk-sessions-section')).toBeNull();
  });
});

describe('MoreScreen: sync card header', () => {
  for (const locale of ['en', 'bn'] as const) {
    it.each([
      [1, 'row'],
      [2, 'column'],
    ])(`(${locale}) at font scale %s lays title and badge out as a %s`, async (fontScale, direction) => {
      await open(locale, { fontScale: fontScale as number });
      const header = screen.getByTestId('more-sync-header');
      expect(header.props.style).toMatchObject({ flexDirection: direction });
      if (direction === 'row') expect(header.props.style).toMatchObject({ flexWrap: 'wrap' });
    });
  }
});

describe('MoreScreen: screen-reader labels of the settings rows', () => {
  it.each([
    ['en', ['Change farm', 'Follow-up reminders, Tasks created after an event', 'Roles and permissions, What each role can do', 'Bangla', 'English']],
    ['bn', null],
  ] as const)('names every row and language segment (%s)', async (locale, labels) => {
    await open(locale);
    const ids = ['more-change-farm', 'more-open-followups', 'more-open-roles', 'more-language-bn', 'more-language-en'];
    for (const [i, id] of ids.entries()) {
      const node = screen.getByTestId(id);
      expect(node.props.accessibilityRole).toBe('button');
      const spoken: unknown = node.props.accessibilityLabel;
      if (labels && spoken !== undefined) expect(spoken).toBe(labels[i]);
    }
    if (labels) {
      expect(screen.getByRole('button', { name: /Follow-up reminders.*after an event/ })).toBeTruthy();
      expect(screen.getByRole('button', { name: /Roles and permissions.*each role/ })).toBeTruthy();
    }
  });
});
