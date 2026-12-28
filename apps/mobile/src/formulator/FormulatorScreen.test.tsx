/**
 * FormulatorScreen component tests (T-20261221-galib-01): mounted over the real auth + sync harnesses with a scripted fetch.
 * Pins the screen-reader labels of the list rows (en + bn), the permission gating of "New recipe", the finalize call and
 * that a stock shortfall blocks it, and that the list is paged by scroll, not by a button.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { fail, ok, sessionReply, type Handler } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { FormulatorScreen } from './FormulatorScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(restoreMount);

function recipe(patch: Record<string, unknown>) {
  return {
    id: 'r1',
    kind: 'FEED_MIXTURE',
    name: 'Morning TMR',
    target_type: 'HERD',
    cattle_id: null,
    target_weight_kg: 550,
    target_milk_l: 20,
    totals: { dm_kg: 17.6, cp_kg: 2.9, me_mj: 190, total_cost_tk: 640 },
    balance_score: 92,
    requirements: { dm_kg: 18, cp_kg: 3, me_mj: 200, ndf_kg: 6, fat_kg: 0.8 },
    is_finalized: false,
    created_at: '2026-12-01T00:00:00.000Z',
    ...patch,
  };
}

const RECIPES = [
  recipe({}),
  recipe({ id: 'r2', kind: 'CONCENTRATE_TEMPLATE', name: 'Dairy mix', is_finalized: true, requirements: null, balance_score: null }),
];

const DETAIL = {
  ...recipe({}),
  lines: [{ name: 'Green maize', amount_kg: 10, dm_kg: 3.3, me_mj: 40, cp_kg: 0.3, cost_tk: 150, feed_item_id: 'f1' }],
};

const FEED = {
  id: 'f1',
  name: 'Green maize',
  feedClass: 'FORAGE',
  effectivePricePerKg: 15,
  nutrition: { dmPct: 33, cpPct: 9, meMjPerKgDm: 12 },
  deletedAt: null,
};

function page(list: unknown[], meta: Record<string, unknown> = {}) {
  return {
    status: 200,
    json: { success: true, data: list, meta: { count: list.length, limit: 20, hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null, ...meta } },
  };
}

interface Seen {
  urls: string[];
  posts: { url: string; body: unknown }[];
  /** PATCH and DELETE calls. */
  writes: { method: string; url: string; body: unknown }[];
}

function makeHandler(opts: { permissions?: string[]; enough?: boolean; pages?: unknown[][]; detail?: unknown; usage?: unknown; feed?: unknown } = {}) {
  const seen: Seen = { urls: [], posts: [], writes: [] };
  const perms = opts.permissions ?? ['*'];
  const handler: Handler = (url, body, method) => {
    seen.urls.push(url);
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: perms });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method === 'GET' && /\/feed\/requirement-settings/.test(url)) return ok({ effective: {} });
    if (method === 'GET' && /\/feed\/concentrations\/page/.test(url)) {
      if (opts.pages) {
        const m = /cursor=c(\d+)/.exec(url);
        const i = m ? Number(m[1]) : 0;
        return page(opts.pages[i] ?? [], { hasNextPage: i + 1 < opts.pages.length, endCursor: `c${i + 1}` });
      }
      return page(RECIPES);
    }
    if (method === 'GET' && /\/inventory-check/.test(url)) {
      return ok(
        opts.enough === false
          ? { can_finalize: false, lines: [], missing: [], shortfalls: [{ name: 'Green maize', needed_kg: 10, available_kg: 4 }] }
          : { can_finalize: true, lines: [], missing: [], shortfalls: [] },
      );
    }
    if (method === 'GET' && /\/feed\/concentrations\/r1$/.test(url)) return ok(opts.detail ?? DETAIL);
    if (method === 'GET' && /\/feed\/concentrations\/r1\/usage$/.test(url)) return opts.usage === undefined ? fail(500, 'down') : ok(opts.usage);
    if ((method === 'PATCH' || method === 'DELETE') && /\/feed\/concentrations\/r1$/.test(url)) {
      seen.writes.push({ method, url, body });
      return ok({ id: 'r1' });
    }
    if (method === 'GET' && /\/inventory\/feed-items\/f1$/.test(url)) return ok(opts.feed ?? FEED);
    if (method === 'GET' && /\/animal-groups/.test(url)) return ok({ items: [{ id: 'g1', name: 'High yielders', memberCount: 4 }] });
    if (method === 'GET' && /\/feed\/requirements\?animalGroupId=g1/.test(url)) {
      return ok({
        animal_group_id: 'g1',
        animal_group_name: 'High yielders',
        group_member_count: 4,
        group_removed: false,
        mixed_group_warning: { nutrient: 'me', max_over_mean_pct: 31, underfed_members: 2, member_count: 4 },
        requirements: { dm_kg: 18, cp_kg: 3, me_mj: 200, ndf_kg: 6, fat_kg: 0.8 },
      });
    }
    if (method === 'POST' && /\/finalize$/.test(url)) {
      seen.posts.push({ url, body });
      return ok({ ok: true });
    }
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
  return { h, seen };
}

describe('FormulatorScreen', () => {
  it('lists recipes with a spoken label: name, type, status, supply, cost, score', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    const label = String(screen.getByTestId('formulator-row-r1').props.accessibilityLabel);
    expect(label).toContain('Morning TMR');
    expect(label).toContain('DM 17.6 kg');
    expect(label).toContain('92');
    expect(String(screen.getByTestId('formulator-row-r2').props.accessibilityLabel)).toContain('Finalized');
  });

  it('reads the same row in Bangla', async () => {
    await open({}, 'bn');
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    expect(String(screen.getByTestId('formulator-row-r1').props.accessibilityLabel)).toContain('কেজি');
  });

  it('shows "New recipe" only with feed.create', async () => {
    await open({ permissions: ['feed.read'] });
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    expect(screen.queryByTestId('formulator-new')).toBeNull();
  });

  it('owner sees "New recipe"; the builder opens with Save and Cancel', async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId('formulator-new')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-new'));
    await waitFor(() => expect(screen.getByTestId('formulator-builder-save')).toBeTruthy());
    expect(screen.getByTestId('formulator-builder-cancel')).toBeTruthy();
  });

  it('asks for the next page when scrolled to the end (no Load more button)', async () => {
    const many = (from: number) => Array.from({ length: 3 }, (_, i) => recipe({ id: `p${from + i}`, name: `Mix ${from + i}` }));
    const { seen } = await open({ pages: [many(0), many(3)] });
    await waitFor(() => expect(screen.getByTestId('formulator-row-p0')).toBeTruthy());
    expect(screen.queryByText('Load more')).toBeNull();
    fireEvent(screen.getByTestId('formulator-list'), 'endReached');
    await waitFor(() => expect(seen.urls.some((u) => /cursor=c1/.test(u))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('formulator-row-p3')).toBeTruthy());
  });

  it('detail: finalize posts to the finalize route once', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-row-r1'));
    await waitFor(() => expect(screen.getByText('Green maize')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-detail-finalize'));
    await waitFor(() => expect(screen.getByTestId('formulator-finalize-enough')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-finalize-confirm'));
    await waitFor(() => expect(seen.posts.length).toBe(1));
    expect(seen.posts[0]!.url).toMatch(/\/feed\/concentrations\/r1\/finalize$/);
  });

  it('detail: a group recipe says "average of N animals" and shows the mixed-group warning as text (en)', async () => {
    const detail = {
      ...DETAIL,
      target_type: 'GROUP',
      animal_group_id: 'g1',
      animal_group_name: 'High yielders',
      group_member_count: 4,
      group_removed: false,
      mixed_group_warning: { nutrient: 'me', max_over_mean_pct: 31, underfed_members: 2, member_count: 4 },
    };
    await open({ detail });
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-row-r1'));
    await waitFor(() => expect(screen.getByTestId('formulator-detail-target')).toBeTruthy());
    expect(screen.getByTestId('formulator-detail-target').props.children).toContain('High yielders');
    expect(screen.getByTestId('formulator-detail-group-average')).toBeTruthy();
    expect(JSON.stringify(screen.getByTestId('formulator-detail-group-mixed').props.children)).toContain('31');
  });

  it('detail: a recipe whose group was removed says so (bn)', async () => {
    const detail = { ...DETAIL, target_type: 'GROUP', animal_group_id: null, group_removed: true, requirements: null, balance_score: null };
    await open({ detail }, 'bn');
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-row-r1'));
    await waitFor(() => expect(screen.getByTestId('formulator-detail-group-removed')).toBeTruthy());
    expect(screen.queryByTestId('formulator-detail-group-average')).toBeNull();
  });

  it('builder: picking a group reads its mean requirement and shows the average and the mixed-group warning', async () => {
    const { seen } = await open();
    await waitFor(() => expect(screen.getByTestId('formulator-new')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-new'));
    await waitFor(() => expect(screen.getByTestId('formulator-builder-save')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-builder-kind-FEED_MIXTURE'));
    await waitFor(() => expect(screen.getByTestId('formulator-builder-target-group')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-builder-target-group'));
    await waitFor(() => expect(screen.getByTestId('formulator-builder-group-g1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-builder-group-g1'));
    await waitFor(() => expect(seen.urls.some((u) => /animalGroupId=g1/.test(u))).toBe(true));
    await waitFor(() => expect(screen.getByTestId('formulator-builder-group-note-average')).toBeTruthy());
    expect(screen.getByTestId('formulator-builder-group-note-mixed')).toBeTruthy();
  });

  it('detail: a stock shortfall is listed and finalize stays disabled', async () => {
    await open({ enough: false });
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-row-r1'));
    await waitFor(() => expect(screen.getByText('Green maize')).toBeTruthy());
    fireEvent.press(screen.getByTestId('formulator-detail-finalize'));
    await waitFor(() => expect(screen.getByTestId('formulator-finalize-short')).toBeTruthy());
    expect(screen.getByTestId('formulator-finalize-confirm').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('Needs segment shows the manual animal fields', async () => {
    await open();
    fireEvent.press(screen.getByTestId('formulator-tab-needs'));
    await waitFor(() => expect(screen.getByTestId('formulator-needs-weight')).toBeTruthy());
    expect(screen.getByTestId('formulator-needs-milk')).toBeTruthy();
  });

  async function openDetail(opts: Parameters<typeof makeHandler>[0] = {}, locale: 'en' | 'bn' = 'en') {
    const r = await open(opts, locale);
    await waitFor(() => expect(screen.getByTestId('formulator-row-r1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('formulator-row-r1'));
    await waitFor(() => expect(screen.getByText('Green maize')).toBeTruthy());
    return r;
  }

  async function openEdit(opts: Parameters<typeof makeHandler>[0] = {}) {
    const r = await openDetail(opts);
    await fireEvent.press(screen.getByTestId('formulator-detail-edit'));
    await waitFor(() => expect(screen.getByTestId('formulator-editor-name')).toBeTruthy());
    return r;
  }

  it('edit: opens with the saved recipe, keeps the type fixed, and a rename sends only the name', async () => {
    const { seen } = await openEdit();
    expect(screen.getByText('Edit recipe')).toBeTruthy();
    expect(screen.getByTestId('formulator-editor-name').props.value).toBe('Morning TMR');
    expect(screen.queryByTestId('formulator-editor-kinds')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('formulator-editor-name'), 'Evening TMR');
    await fireEvent.press(screen.getByTestId('formulator-editor-save'));
    await waitFor(() => expect(seen.writes.length).toBe(1));
    expect(seen.writes[0]).toMatchObject({ method: 'PATCH', body: { name: 'Evening TMR' } });
    expect(Object.keys(seen.writes[0]!.body as object)).toEqual(['name']);
  });

  it('edit: saving with nothing changed sends nothing', async () => {
    const { seen } = await openEdit();
    await fireEvent.press(screen.getByTestId('formulator-editor-save'));
    await waitFor(() => expect(screen.queryByTestId('formulator-editor-save')).toBeNull());
    expect(seen.writes).toEqual([]);
  });

  it('edit: a feed archived in inventory is marked on its line', async () => {
    await openEdit({ feed: { ...FEED, deletedAt: '2026-12-01T00:00:00.000Z' } });
    expect(screen.getByTestId('formulator-editor-archived-f1')).toBeTruthy();
  });

  it('edit and archive follow the permissions', async () => {
    await openDetail({ permissions: ['feed.read'] });
    expect(screen.queryByTestId('formulator-detail-edit')).toBeNull();
    expect(screen.queryByTestId('formulator-detail-archive')).toBeNull();
  });

  it('archive: names the plans and recipes that use it, then archives on confirm', async () => {
    const { seen } = await openDetail({ usage: { plans: [{ id: 'p1', name: 'Milking plan', applied: true }], recipes: [{ id: 'r9', name: 'Big TMR' }] } });
    await fireEvent.press(screen.getByTestId('formulator-detail-archive'));
    await waitFor(() => expect(screen.getByText('This recipe is in use')).toBeTruthy());
    expect(screen.getByText(/Milking plan, Big TMR/)).toBeTruthy();
    expect(screen.getByText(/applied to animals now/)).toBeTruthy();
    expect(seen.writes).toEqual([]);
    await fireEvent.press(screen.getByTestId('confirm-sheet-confirm'));
    await waitFor(() => expect(seen.writes.length).toBe(1));
    expect(seen.writes[0]!.method).toBe('DELETE');
  });

  it('archive: a failed usage check is said, not read as "unused" (bn)', async () => {
    await openDetail({}, 'bn');
    await fireEvent.press(screen.getByTestId('formulator-detail-archive'));
    await waitFor(() => expect(screen.getByText(/কোথায় ব্যবহার হচ্ছে তা দেখা যায়নি/)).toBeTruthy());
  });
});
