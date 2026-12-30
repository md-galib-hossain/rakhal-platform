/**
 * Feed plans segment tests (T-20261222-galib-11): the Formulator screen mounted over the real auth + sync harnesses with a
 * scripted fetch. Pins the spoken label of a plan row (en + bn), the permission gating (a worker reads, never writes), the
 * fit grid of the detail, the apply call and its done view, the create call, the archive flow with its "applied" second
 * confirmation, and that the list is paged by scroll, not by a button.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { FormulatorScreen } from './FormulatorScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Flush the act scope each press opened before the tree is torn down (LESSONS 2026-12-08: an unflushed press wedges the next mount).
afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

function plan(patch: Record<string, unknown>) {
  return {
    id: 'p1',
    name: 'Lactation ration',
    kind: 'PLAN',
    notes: 'Winter mix',
    made_for_cattle_id: null,
    made_for_animal_group_id: null,
    is_active: true,
    applied_to: { cattle_ids: ['c1', 'c2'], group_ids: ['g1'], herd: false },
    lines: [
      { id: 'l1', line_type: 'FEED_ITEM', feed_item_id: 'f1', concentration_id: null, name: 'Green maize', recipe_kind: null, kg_per_day: 12, sort_order: 0 },
      { id: 'l2', line_type: 'PREPARED', feed_item_id: null, concentration_id: 'r1', name: 'Dairy mix', recipe_kind: 'CONCENTRATE_TEMPLATE', kg_per_day: 3.5, sort_order: 1 },
    ],
    total_kg_per_day: 15.5,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-02T00:00:00.000Z',
    ...patch,
  };
}

const PARTIAL = plan({
  id: 'p3',
  name: 'Partial ration',
  applied_to: { cattle_ids: [], group_ids: [], herd: false },
  lines: [
    { id: 'l1', line_type: 'FEED_ITEM', feed_item_id: 'f1', concentration_id: null, name: 'Green maize', recipe_kind: null, kg_per_day: 12, sort_order: 0 },
    { id: 'l9', line_type: 'FEED_ITEM', feed_item_id: null, concentration_id: null, name: 'Gone feed', recipe_kind: null, kg_per_day: 3, sort_order: 1 },
  ],
  total_kg_per_day: 15,
});

const PLANS = [
  plan({}),
  plan({ id: 'p2', name: 'Dry cow ration', notes: null, applied_to: { cattle_ids: [], group_ids: [], herd: false }, total_kg_per_day: 8, lines: [] }),
  PARTIAL,
];

const PREVIEW = {
  lines: [],
  supply: { as_fed_kg: 15.5, dm_kg: 11.2, cp_kg: 1.9, me_mj: 120 },
  supply_complete: true,
  fit: { severity: 'warn', estimated: false },
  nutrients: [
    { key: 'dm', unit: 'kg', supply: 11.2, requirement: 14.4, max: null, delta_pct: -22.2, severity: 'bad', measured: true },
    { key: 'cp', unit: 'kg', supply: 1.9, requirement: 2, max: null, delta_pct: -5, severity: 'ok', measured: true },
    { key: 'me', unit: 'MJ', supply: 120, requirement: 141, max: null, delta_pct: -14.9, severity: 'warn', measured: true },
  ],
  inputs: {},
  flags: [],
};

function page(list: unknown[], meta: Record<string, unknown> = {}) {
  return {
    status: 200,
    json: { success: true, data: list, meta: { count: list.length, limit: 20, hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null, ...meta } },
  };
}

interface Seen {
  urls: string[];
  calls: { method: string; url: string; body: unknown }[];
}

function makeHandler(opts: { permissions?: string[]; pages?: unknown[][]; archiveNeedsRemoval?: boolean; applyConflict?: boolean } = {}) {
  const seen: Seen = { urls: [], calls: [] };
  const perms = opts.permissions ?? ['*'];
  const handler: Handler = (url, body, method) => {
    seen.urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'GET' && /\/feed\/requirement-settings/.test(url)) return ok({ effective: {} });
    if (method === 'GET' && /\/feed\/plans(\?|$)/.test(url)) {
      if (opts.pages) {
        const m = /cursor=c(\d+)/.exec(url);
        const i = m ? Number(m[1]) : 0;
        return page(opts.pages[i] ?? [], { hasNextPage: i + 1 < opts.pages.length, endCursor: `c${i + 1}` });
      }
      return page(PLANS);
    }
    if (method === 'POST' && /\/feed\/plans\/preview-fit$/.test(url)) {
      seen.calls.push({ method, url, body });
      return ok(PREVIEW);
    }
    if (method === 'POST' && /\/feed\/plans\/p1\/apply$/.test(url)) {
      seen.calls.push({ method, url, body });
      if (opts.applyConflict) return fail(409, 'Some cows are already on a group plan');
      return ok({
        plan_id: 'p1',
        assignments: [{ id: 'a1' }],
        replaced: [{ plan_name: 'Old ration' }],
        leaves_group_program: [],
      });
    }
    if (method === 'POST' && /\/feed\/plans$/.test(url)) {
      seen.calls.push({ method, url, body });
      return ok(plan({ id: 'p9', name: 'New one' }));
    }
    if (method === 'DELETE' && /\/feed\/plans\/p1/.test(url)) {
      seen.calls.push({ method, url, body });
      if (opts.archiveNeedsRemoval && !/removeAssignments=true/.test(url)) return fail(409, 'Plan is applied');
      return ok({ id: 'p1', archived: true, removed_assignments: 0 });
    }
    if (method === 'GET' && /\/inventory\/feed-items\/formulation/.test(url)) return page([{ id: 'fi1', name: 'Silage', currentStock: 50 }]);
    if (method === 'GET' && /\/animal-groups/.test(url)) return ok({ items: [{ id: 'g1', name: 'High yielders', memberCount: 4 }] });
    if (method === 'GET') return ok([]);
    return ok({ ok: true });
  };
  return { handler, seen };
}

async function open(opts: Parameters<typeof makeHandler>[0] = {}, locale: 'en' | 'bn' = 'en') {
  const { handler, seen } = makeHandler(opts);
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <FormulatorScreen />
      </ToastProvider>
    </h.Tree>,
    { locale },
  );
  await waitFor(() => expect(screen.getByTestId('screen-formulator')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('formulator-tab-plans'));
  await waitFor(() => expect(screen.getByTestId('plans-row-p1')).toBeTruthy());
  return { h, seen };
}

describe('Feed plans segment', () => {
  it('lists plans with a spoken label: name, status, summary, where it is applied (en)', async () => {
    await open();
    const label = String(screen.getByTestId('plans-row-p1').props.accessibilityLabel);
    expect(label).toContain('Lactation ration');
    expect(label).toContain('Applied');
    expect(label).toContain('15.5');
    expect(label).toContain('Cows: 2');
    expect(String(screen.getByTestId('plans-row-p2').props.accessibilityLabel)).toContain('Not applied');
  });

  it('reads the same row in Bangla', async () => {
    await open({}, 'bn');
    expect(String(screen.getByTestId('plans-row-p1').props.accessibilityLabel)).toContain('কেজি');
  });

  it('shows "New plan" only with feed.create, and a worker sees no actions in the detail', async () => {
    await open({ permissions: ['feed.read'] });
    expect(screen.queryByTestId('plans-new')).toBeNull();
    await fireEvent.press(screen.getByTestId('plans-row-p1'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-total')).toBeTruthy());
    expect(screen.queryByTestId('plan-detail-apply')).toBeNull();
    expect(screen.queryByTestId('plan-detail-edit')).toBeNull();
    expect(screen.queryByTestId('plan-detail-archive')).toBeNull();
  });

  it('asks for the next page when scrolled to the end (no Load more button)', async () => {
    const many = (from: number) => Array.from({ length: 3 }, (_, i) => plan({ id: `q${from + i}`, name: `Plan ${from + i}` }));
    const { seen } = await open({ pages: [[plan({}), ...many(0)], many(3)] });
    expect(screen.queryByText('Load more')).toBeNull();
    await fireEvent(screen.getByTestId('plans-list'), 'endReached');
    await waitFor(() => expect(seen.urls.some((u) => /\/feed\/plans\?.*cursor=c1/.test(u))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('plans-row-q3')).toBeTruthy());
  });

  it('detail: lines, where it is applied and the server fit of an average animal', async () => {
    const { seen } = await open();
    await fireEvent.press(screen.getByTestId('plans-row-p1'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-fit')).toBeTruthy());
    expect(screen.getByText('Green maize')).toBeTruthy();
    expect(screen.getByTestId('plan-detail-applied')).toBeTruthy();
    expect(screen.getByTestId('plan-detail-fit-dm-badge')).toBeTruthy();
    const ask = seen.calls.find((c) => /preview-fit$/.test(c.url));
    expect(ask?.body).toEqual({
      lines: [
        { lineType: 'FEED_ITEM', feedItemId: 'f1', kgPerDay: 12 },
        { lineType: 'PREPARED', concentrationId: 'r1', kgPerDay: 3.5 },
      ],
      manual: { weightKg: 550, milkTargetL: 20 },
    });
  });

  it('apply to the whole herd posts the target and shows what it replaced', async () => {
    const { seen } = await open();
    await fireEvent.press(screen.getByTestId('plans-row-p1'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-apply')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-detail-apply'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-mode-herd')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-apply-mode-herd'));
    await fireEvent.press(screen.getByTestId('plan-apply-confirm'));
    // Whole herd asks first: nothing is sent until the owner confirms.
    await waitFor(() => expect(screen.getByText('Apply to the whole herd?')).toBeTruthy());
    expect(seen.calls.some((c) => /\/apply$/.test(c.url))).toBe(false);
    await fireEvent.press(screen.getByTestId('confirm-sheet-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-done')).toBeTruthy());
    const call = seen.calls.find((c) => /\/p1\/apply$/.test(c.url));
    expect(call?.body).toEqual({ targetType: 'HERD' });
    expect(JSON.stringify(screen.getByTestId('plan-apply-replaced').props.children)).toContain('Old ration');
    await fireEvent.press(screen.getByTestId('plan-apply-done-close'));
    await waitFor(() => expect(screen.queryByTestId('plan-detail-apply')).toBeNull());
  });

  it('detail: a plan with no usable lines says there is no fit instead of loading forever', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('plans-row-p2'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-fit-none')).toBeTruthy());
    expect(screen.queryByTestId('plan-detail-fit-loading')).toBeNull();
  });

  it('detail: a line whose feed was removed is flagged, the fit covers the rest', async () => {
    const { seen } = await open();
    await fireEvent.press(screen.getByTestId('plans-row-p3'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-fit-partial')).toBeTruthy());
    const ask = seen.calls.find((c) => /preview-fit$/.test(c.url));
    expect((ask?.body as { lines: unknown[] }).lines).toHaveLength(1);
  });

  it('apply with no cow chosen says so and sends nothing', async () => {
    const { seen } = await open();
    await fireEvent.press(screen.getByTestId('plans-row-p1'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-apply')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-detail-apply'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-confirm')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-apply-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-error')).toBeTruthy());
    expect(seen.calls.some((c) => /\/apply$/.test(c.url))).toBe(false);
  });

  it('apply to a group that overlaps another group plan shows the conflict, not a generic failure', async () => {
    await open({ applyConflict: true });
    await fireEvent.press(screen.getByTestId('plans-row-p1'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-apply')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-detail-apply'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-mode-group')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-apply-mode-group'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-group-g1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-apply-group-g1'));
    await fireEvent.press(screen.getByTestId('plan-apply-confirm'));
    await waitFor(() => expect(screen.getByTestId('plan-apply-error')).toBeTruthy());
    expect(JSON.stringify(screen.getByTestId('plan-apply-error').props.children)).toContain('group');
  });

  it('archive of an applied plan asks again, then removes it from the animals', async () => {
    const { seen } = await open({ archiveNeedsRemoval: true });
    await fireEvent.press(screen.getByTestId('plans-row-p1'));
    await waitFor(() => expect(screen.getByTestId('plan-detail-archive')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plan-detail-archive'));
    await waitFor(() => expect(screen.getByText('Archive this plan?')).toBeTruthy());
    await fireEvent.press(screen.getAllByText('Archive').at(-1)!);
    await waitFor(() => expect(screen.getByText('This plan is in use')).toBeTruthy());
    expect(seen.calls.filter((c) => c.method === 'DELETE').length).toBe(1);
    await fireEvent.press(screen.getByText('Remove and archive'));
    await waitFor(() => expect(seen.calls.filter((c) => c.method === 'DELETE').length).toBe(2));
    expect(seen.calls.filter((c) => c.method === 'DELETE')[1]!.url).toMatch(/removeAssignments=true/);
  });

  it('the editor needs a name and an amount: Save with nothing entered shows the error and sends nothing', async () => {
    const { seen } = await open();
    await fireEvent.press(screen.getByTestId('plans-new'));
    await waitFor(() => expect(screen.getByTestId('plan-editor-save')).toBeTruthy());
    expect(screen.getByTestId('plan-editor-cancel')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('plan-editor-save'));
    await waitFor(() => expect(screen.getByTestId('plan-editor-error')).toBeTruthy());
    expect(seen.calls.some((c) => c.method === 'POST' && /\/feed\/plans$/.test(c.url))).toBe(false);
  });

  it('the editor saves a new plan: name, a picked feed and an amount go out in one POST, then the list reloads', async () => {
    const { seen } = await open();
    const listLoads = () => seen.urls.filter((u) => /\/feed\/plans\?/.test(u)).length;
    const before = listLoads();
    await fireEvent.press(screen.getByTestId('plans-new'));
    await waitFor(() => expect(screen.getByTestId('plan-editor-name')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('plan-editor-name'), '  Dry ration  ');
    await fireEvent.press(screen.getByTestId('plan-editor-add-feed'));
    await waitFor(() => expect(screen.getByTestId('formulator-picker-item-fi1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('formulator-picker-item-fi1'));
    await fireEvent.press(screen.getByTestId('formulator-picker-close'));
    await waitFor(() => expect(screen.getByTestId('plan-editor-amount-fi1')).toBeTruthy());
    await fireEvent.changeText(screen.getByTestId('plan-editor-amount-fi1'), '4');
    await fireEvent.press(screen.getByTestId('plan-editor-save'));
    await waitFor(() => expect(seen.calls.some((c) => c.method === 'POST' && /\/feed\/plans$/.test(c.url))).toBe(true));
    const post = seen.calls.find((c) => c.method === 'POST' && /\/feed\/plans$/.test(c.url));
    expect(post?.body).toEqual({ name: 'Dry ration', lines: [{ lineType: 'FEED_ITEM', feedItemId: 'fi1', kgPerDay: 4 }] });
    await waitFor(() => expect(listLoads()).toBeGreaterThan(before));
  });

  it('the filter button opens a sheet; archived plans load only after Apply, and Reset turns it off', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('plans-row-p1')).toBeTruthy());
    expect(screen.queryByTestId('plans-filter-count')).toBeNull();
    await fireEvent.press(screen.getByTestId('plans-filter-button'));
    await waitFor(() => expect(screen.getByTestId('plans-filter-archived')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plans-filter-archived'));
    expect(seen.urls.some((u) => /includeArchived=true/.test(u))).toBe(false);
    await fireEvent.press(screen.getByTestId('plans-filter-apply'));
    await waitFor(() => expect(seen.urls.some((u) => /includeArchived=true/.test(u))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('plans-filter-count')).toBeTruthy());
    expect(String(screen.getByTestId('plans-filter-button').props.accessibilityLabel)).toContain('Active and archived');
    await fireEvent.press(screen.getByTestId('plans-filter-button'));
    await waitFor(() => expect(screen.getByTestId('plans-filter-reset')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('plans-filter-reset'));
    await waitFor(() => expect(screen.queryByTestId('plans-filter-count')).toBeNull());
  });
});
