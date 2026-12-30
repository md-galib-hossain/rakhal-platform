import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { ok, sessionReply, type Handler } from '../../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../../test-utils/mount.tsx';
import { syncHarness } from '../../test-utils/sync-harness.tsx';
import type { CattleDetail } from '../cattle-detail-model.ts';
import { LogMilkModal } from './LogMilkModal.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  restoreMount();
});

const mockDetail: CattleDetail = {
  id: 'c1',
  tagNumber: 'GALIB_001',
  name: 'Lokkhi',
  gender: 'FEMALE',
  animalCategory: 'COW',
  herdStatus: 'ACTIVE',
  productionStatus: 'MILKING',
  healthStatus: 'HEALTHY',
  reproductiveStatus: 'OPEN',
  lactationStage: 'LATE',
  breedName: 'Sahiwal',
  shedName: 'Main Shed',
  motherLabel: null,
  fatherLabel: null,
  dateOfBirth: '2022-08-10',
  avgDailyYield7d: 14.5,
  hasMilkHold: false,
  age: { years: 4, months: 3 },
  childrenCount: 2,
  lastWeightKg: 420,
  aqrScore: 85,
  overview: null,
  reproduction: null,
  health: null,
  pedigree: null,
  feedRequirement: null,
  finance: null,
  timelineEvents: [],
  upcomingEvents: [],
  updatedAt: new Date().toISOString(),
};

async function openModal(
  h: ReturnType<typeof syncHarness>,
  props: Partial<React.ComponentProps<typeof LogMilkModal>> = {},
) {
  return mount(
    <h.Tree>
      <LogMilkModal
        visible={true}
        detail={mockDetail}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        {...props}
      />
    </h.Tree>,
  );
}

describe('LogMilkModal', () => {
  it('renders header, date trigger, session pills, tank switcher fallback, and opens date picker', async () => {
    const h = syncHarness();
    await openModal(h);

    expect(screen.getByText('Log Milk')).toBeTruthy();
    expect(screen.getByText('Lokkhi')).toBeTruthy();
    expect(screen.getByTestId('log-milk-date-trigger')).toBeTruthy();
    expect(screen.getByTestId('log-milk-session-morning')).toBeTruthy();
    expect(screen.getByTestId('log-milk-session-noon')).toBeTruthy();
    expect(screen.getByTestId('log-milk-session-evening')).toBeTruthy();
    expect(screen.getByTestId('log-milk-session-night')).toBeTruthy();
    expect(screen.getByTestId('log-milk-tank-btn')).toBeTruthy();
    expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Select Milk Tank');

    await fireEvent.press(screen.getByTestId('log-milk-date-trigger'));
    await waitFor(() => expect(screen.getByTestId('log-milk-date-picker')).toBeTruthy());
  });

  it('prefills existing yield, tank name, and yield dots when switching sessions', async () => {
    const handler: Handler = (url, _body, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
      if (method === 'GET' && url.includes('/milk/log')) {
        return ok({
          sessionConfig: { morning: true, noon: true, evening: true, night: true },
          defaultTankId: 'tank-1',
          tanks: [
            { id: 'tank-1', name: 'Tank A', tankType: 'SELLABLE', isPrimary: true },
            { id: 'tank-2', name: 'Tank B', tankType: 'SELLABLE', isPrimary: false },
          ],
          entries: [
            {
              cattleId: 'c1',
              tankId: 'tank-1',
              log: {
                morningL: 8.5,
                eveningL: 6.0,
                tankIds: {
                  EVENING: 'tank-2',
                },
                updatedAt: {
                  MORNING: '2026-12-01T06:00:00.000Z',
                },
              },
            },
          ],
        });
      }
      return ok({ ok: true });
    };

    const h = syncHarness({ handler });
    await openModal(h);

    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toMatch(/^Tank /));

    await fireEvent.press(screen.getByTestId('log-milk-session-morning'));
    expect(screen.getByTestId('log-milk-yield-input').props.value).toBe('8.5');
    expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Tank A');

    await fireEvent.press(screen.getByTestId('log-milk-session-noon'));
    expect(screen.getByTestId('log-milk-yield-input').props.value).toBe('');
    expect(screen.getByTestId('log-milk-session-dot-morning')).toBeTruthy();
    expect(screen.getByTestId('log-milk-session-dot-evening')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('log-milk-session-evening'));
    expect(screen.getByTestId('log-milk-yield-input').props.value).toBe('6');
    expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Tank B');
  });

  it('validates yield > 0 and shows error without submitting', async () => {
    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const h = syncHarness();
    await openModal(h, { onSuccess, onClose });

    await fireEvent.press(screen.getByTestId('log-milk-save'));
    await waitFor(() => expect(screen.getByTestId('log-milk-error')).toBeTruthy());

    await fireEvent.changeText(screen.getByTestId('log-milk-yield-input'), '0');
    await fireEvent.press(screen.getByTestId('log-milk-save'));
    await waitFor(() => expect(screen.getByTestId('log-milk-error')).toBeTruthy());

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows withdrawal warning banner and disables saving when hasMilkHold is true', async () => {
    const onSuccess = jest.fn();
    const h = syncHarness();
    await openModal(h, {
      detail: { ...mockDetail, hasMilkHold: true },
      onSuccess,
    });

    expect(screen.getByTestId('log-milk-hold-banner')).toBeTruthy();
    const saveBtn = screen.getByTestId('log-milk-save');
    expect(saveBtn.props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(saveBtn);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('enqueues milk.saveLog payload via sync and calls onSuccess and onClose', async () => {
    const capturedPosts: Array<{ url: string; body: unknown }> = [];
    const submits: unknown[] = [];
    const handler: Handler = (url, body, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
      if (method === 'POST' && url.endsWith('/milk/submit')) submits.push(body);
      if (method === 'GET' && url.includes('/milk/log')) {
        return ok({
          sessionConfig: { morning: true, noon: true, evening: true, night: true },
          tanks: [{ id: 'tank-primary', name: 'Primary Tank', tankType: 'SELLABLE', isPrimary: true }],
          entries: [
            {
              cattleId: 'c1',
              log: {
                morningL: 7.0,
                updatedAt: { MORNING: '2026-12-01T06:00:00.000Z' },
              },
            },
          ],
        });
      }
      if (method === 'POST' && url.endsWith('/milk/log')) {
        capturedPosts.push({ url, body });
        return ok({ ok: true });
      }
      return ok({ ok: true });
    };

    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const h = syncHarness({ handler });
    await openModal(h, { onSuccess, onClose });

    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Primary Tank'));

    await fireEvent.press(screen.getByTestId('log-milk-session-morning'));
    await fireEvent.changeText(screen.getByTestId('log-milk-yield-input'), '9.25');
    await fireEvent.press(screen.getByTestId('log-milk-save'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);

    await waitFor(() => expect(capturedPosts.length).toBeGreaterThanOrEqual(1));
    const post = capturedPosts[0]!;
    expect(post.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      session: 'MORNING',
      entries: [
        {
          cattleId: 'c1',
          yieldL: 9.25,
          baseUpdatedAt: '2026-12-01T06:00:00.000Z',
          tankId: 'tank-primary',
        },
      ],
    });
    await waitFor(() => expect(submits).toEqual([{ date: expect.any(String), session: 'MORNING' }]));
  });

  it('switches tank via TankSelectorSheet and submits the newly selected tankId', async () => {
    const capturedPosts: Array<{ url: string; body: unknown }> = [];
    const handler: Handler = (url, body, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
      if (method === 'GET' && url.includes('/milk/log')) {
        return ok({
          sessionConfig: { morning: true, noon: true, evening: true, night: true },
          defaultTankId: 'tank-1',
          tanks: [
            { id: 'tank-1', name: 'Milk Tank 1', tankType: 'SELLABLE', isPrimary: true, totalCapacityL: 500 },
            { id: 'tank-2', name: 'Chiller B', tankType: 'SELLABLE', isPrimary: false, totalCapacityL: 300 },
          ],
          entries: [],
        });
      }
      if (method === 'POST' && url.endsWith('/milk/log')) {
        capturedPosts.push({ url, body });
        return ok({ ok: true });
      }
      return ok({ ok: true });
    };

    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const h = syncHarness({ handler });
    await openModal(h, { onSuccess, onClose });

    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Milk Tank 1'));

    await fireEvent.press(screen.getByTestId('log-milk-session-noon'));
    await fireEvent.press(screen.getByTestId('log-milk-tank-btn'));
    await waitFor(() => expect(screen.getByTestId('log-milk-tank-selector')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('tank-option-tank-2'));
    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Chiller B'));

    await fireEvent.changeText(screen.getByTestId('log-milk-yield-input'), '5.5');
    await fireEvent.press(screen.getByTestId('log-milk-save'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(capturedPosts.length).toBeGreaterThanOrEqual(1));
    const post = capturedPosts[0]!;
    expect(post.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      session: 'NOON',
      entries: [
        {
          cattleId: 'c1',
          yieldL: 5.5,
          tankId: 'tank-2',
        },
      ],
    });
  });

  it('loads tanks from /inventory/milk-tanks when /milk/log has no tanks field, switches tank, and submits chosen tankId', async () => {
    const capturedPosts: Array<{ url: string; body: unknown }> = [];
    const handler: Handler = (url, body, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
      if (method === 'GET' && url.includes('/milk/log')) {
        return ok({
          entries: [],
        });
      }
      if (method === 'GET' && url.includes('/inventory/milk-tanks')) {
        return ok({
          items: [
            { id: 'tank-deleted', name: 'Old Tank', tankType: 'SELLABLE', isPrimary: false, deletedAt: '2026-01-01T00:00:00Z' },
            { id: 'tank-1', name: 'Main Chiller', tankType: 'SELLABLE', isPrimary: true, totalCapacityL: 500 },
            { id: 'tank-2', name: 'Reserve Can', tankType: 'SELLABLE', isPrimary: false, totalCapacityL: 200 },
          ],
        });
      }
      if (method === 'POST' && url.endsWith('/milk/log')) {
        capturedPosts.push({ url, body });
        return ok({ ok: true });
      }
      return ok({ ok: true });
    };

    const onSuccess = jest.fn();
    const onClose = jest.fn();
    const h = syncHarness({ handler });
    await openModal(h, { onSuccess, onClose });

    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Main Chiller'));

    await fireEvent.press(screen.getByTestId('log-milk-session-evening'));
    await fireEvent.press(screen.getByTestId('log-milk-tank-btn'));
    await waitFor(() => expect(screen.getByTestId('log-milk-tank-selector')).toBeTruthy());

    expect(screen.queryByTestId('tank-option-tank-deleted')).toBeNull();

    await fireEvent.press(screen.getByTestId('tank-option-tank-2'));
    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Reserve Can'));

    await fireEvent.changeText(screen.getByTestId('log-milk-yield-input'), '7.25');
    await fireEvent.press(screen.getByTestId('log-milk-save'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(capturedPosts.length).toBeGreaterThanOrEqual(1));
    const post = capturedPosts[0]!;
    expect(post.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      session: 'EVENING',
      entries: [
        {
          cattleId: 'c1',
          yieldL: 7.25,
          tankId: 'tank-2',
        },
      ],
    });
  });

  it('loads tanks from sync.readCache(milkTanks) and sessionConfig from cache when /milk/log has no tanks and /inventory/milk-tanks fails', async () => {
    const capturedPosts: Array<{ url: string; body: unknown }> = [];
    const handler: Handler = (url, body, method) => {
      if (url.endsWith('/auth/refresh')) return sessionReply(1);
      if (url.endsWith('/auth/me')) return ok({ permissions: ['*'] });
      if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Green Valley', slug: 'gv', role: 'OWNER' }]);
      if (method === 'GET' && url.includes('/milk/log')) {
        return ok({ entries: [] });
      }
      if (method === 'GET' && url.includes('/inventory/milk-tanks')) {
        return { status: 500, body: { message: 'Server error' } };
      }
      if (method === 'POST' && url.endsWith('/milk/log')) {
        capturedPosts.push({ url, body });
        return ok({ ok: true });
      }
      return ok({ ok: true });
    };

    const h = syncHarness({ handler });
    const onSuccess = jest.fn();
    const onClose = jest.fn();
    let setModalVisible!: (v: boolean) => void;
    function Wrapper() {
      const [vis, setVis] = useState(false);
      setModalVisible = setVis;
      return (
        <h.Tree>
          <LogMilkModal visible={vis} detail={mockDetail} onClose={onClose} onSuccess={onSuccess} />
        </h.Tree>
      );
    }
    await mount(<Wrapper />);

    await waitFor(() => expect(h.sync().ready).toBe(true));

    await h.db.run(
      'INSERT INTO cache_rows (farm_id, entity, id, search, data) VALUES (?, ?, ?, ?, ?)',
      [
        'farm-1',
        'milkTanks',
        'cache-tank-1',
        'cached primary',
        JSON.stringify({ id: 'cache-tank-1', name: 'Cached Primary', tankType: 'SELLABLE', isPrimary: true }),
      ],
    );
    await h.db.run(
      'INSERT INTO cache_rows (farm_id, entity, id, search, data) VALUES (?, ?, ?, ?, ?)',
      [
        'farm-1',
        'milkTanks',
        'cache-tank-2',
        'cached secondary',
        JSON.stringify({ id: 'cache-tank-2', name: 'Cached Secondary', tankType: 'SELLABLE', isPrimary: false }),
      ],
    );
    await h.db.run('INSERT INTO meta (key, value) VALUES (?, ?)', [
      'session_config:farm-1',
      JSON.stringify({ morning: true, noon: false, evening: true, night: false }),
    ]);

    await act(async () => {
      setModalVisible(true);
    });

    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Cached Primary'));
    expect(screen.getByTestId('log-milk-session-morning')).toBeTruthy();
    expect(screen.getByTestId('log-milk-session-evening')).toBeTruthy();
    expect(screen.queryByTestId('log-milk-session-noon')).toBeNull();
    expect(screen.queryByTestId('log-milk-session-night')).toBeNull();

    await fireEvent.press(screen.getByTestId('log-milk-session-morning'));
    await fireEvent.press(screen.getByTestId('log-milk-tank-btn'));
    await waitFor(() => expect(screen.getByTestId('log-milk-tank-selector')).toBeTruthy());

    await fireEvent.press(screen.getByTestId('tank-option-cache-tank-2'));
    await waitFor(() => expect(screen.getByTestId('log-milk-tank-name').props.children).toBe('Cached Secondary'));

    await fireEvent.changeText(screen.getByTestId('log-milk-yield-input'), '11');
    await fireEvent.press(screen.getByTestId('log-milk-save'));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(capturedPosts.length).toBeGreaterThanOrEqual(1));
    expect(capturedPosts[0]!.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      session: 'MORNING',
      entries: [
        {
          cattleId: 'c1',
          yieldL: 11,
          tankId: 'cache-tank-2',
        },
      ],
    });
  });
});
