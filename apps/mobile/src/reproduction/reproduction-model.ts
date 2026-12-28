/**
 * Reproduction screen model: parses `GET /reproduction/dashboard` and `GET /reproduction/cows` into the few shapes the
 * screen draws. Pure (no React Native). The API has no typed response for either, so every field is checked here.
 */
import { farmDayKey } from '@rakhal/domain';

export type ReproStatus = 'NOT_ELIGIBLE' | 'POSTPARTUM_WAITING' | 'OPEN' | 'BRED_AWAITING_CONFIRMATION' | 'PREGNANT';

/** The three statuses `GET /reproduction/cows` lists, plus "all". */
export type CowFilter = 'all' | 'OPEN' | 'BRED_AWAITING_CONFIRMATION' | 'PREGNANT';
export const COW_FILTERS: readonly CowFilter[] = ['all', 'OPEN', 'BRED_AWAITING_CONFIRMATION', 'PREGNANT'];

export type ActionGroup = 'readyForAi' | 'inHeat' | 'pregnancyCheck' | 'calving' | 'dryOff';
export const ACTION_GROUPS: readonly ActionGroup[] = ['readyForAi', 'inHeat', 'pregnancyCheck', 'calving', 'dryOff'];

export interface ReproKpis {
  heatDetectionRate: number | null;
  conceptionRate: number | null;
  pregnancyRate: number | null;
  calvingInterval: number | null;
}

export interface AnimalRef {
  cattleId: string;
  name: string | null;
  tag: string | null;
}

export interface ActionRow extends AnimalRef {
  group: ActionGroup;
  /** Days open (ready for AI) or days until calving (negative = overdue). */
  days: number | null;
  /** Heat time, AI date or dry-off target, depending on the group. */
  date: string | null;
  /** A repeat pregnancy check, not the first one. */
  recheck: boolean;
}

export interface ForecastRow extends AnimalRef {
  date: string | null;
  daysLeft: number | null;
}

export interface CowRow extends AnimalRef {
  status: ReproStatus | null;
  lastAiDate: string | null;
  pregnancyChecked: boolean;
  daysOpen: number | null;
  daysPregnant: number | null;
  expectedCalvingDate: string | null;
}

export interface ReproDashboard {
  kpis: ReproKpis;
  actions: Record<ActionGroup, ActionRow[]>;
  /** The server cut this group's list at its cap, so the shown count is a lower bound. */
  capped: Record<ActionGroup, boolean>;
  forecast: ForecastRow[];
}

export interface CowPage {
  items: CowRow[];
  nextCursor: string | null;
  hasMore: boolean;
}

/** Days-open thresholds, the same as the web list. */
export const DAYS_OPEN_WARN = 120;
export const DAYS_OPEN_DANGER = 180;

type Rec = Record<string, unknown>;

const rec = (v: unknown): Rec | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.map(rec).filter((r): r is Rec => r !== null) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function animal(r: Rec): AnimalRef | null {
  const cattleId = str(r.cattle_id);
  return cattleId ? { cattleId, name: str(r.name), tag: str(r.tag) } : null;
}

/** Whole farm days from today to `iso` (negative when it has passed). */
export function daysFromToday(iso: string, now: number = Date.now()): number | null {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  return Math.round((Date.parse(farmDayKey(then)) - Date.parse(farmDayKey(now))) / 86_400_000);
}

function actionRows(
  raw: unknown,
  group: ActionGroup,
  pick: (r: Rec) => { days?: number | null; date?: string | null },
  recheck = false,
): ActionRow[] {
  return list(raw).flatMap((r) => {
    const a = animal(r);
    if (!a) return [];
    const { days = null, date = null } = pick(r);
    return [{ ...a, group, days, date, recheck }];
  });
}

/** `dashboard()` returns at most this many rows per attention list. */
export const ACTION_LIST_CAP = 20;

export function parseDashboard(raw: unknown, now: number = Date.now()): ReproDashboard {
  const root = rec(raw) ?? {};
  const k = rec(root.kpis) ?? {};
  const a = rec(root.action_required) ?? {};
  const aiDate = (r: Rec) => ({ date: str(r.ai_date) });
  const full = (...lists: unknown[]) => lists.some((l) => Array.isArray(l) && l.length >= ACTION_LIST_CAP);
  return {
    capped: {
      readyForAi: full(a.ready_for_ai),
      inHeat: full(a.in_heat_now),
      pregnancyCheck: full(a.pregnancy_check_due, a.pregnancy_recheck_due),
      calving: full(a.calving_next_7_days),
      dryOff: full(a.dryoff_due_14_days),
    },
    kpis: {
      heatDetectionRate: num(k.heat_detection_rate_pct),
      conceptionRate: num(k.conception_rate_pct),
      pregnancyRate: num(k.pregnancy_rate_pct),
      calvingInterval: num(k.avg_calving_interval_days),
    },
    actions: {
      readyForAi: actionRows(a.ready_for_ai, 'readyForAi', (r) => ({ days: num(r.days_open) })),
      inHeat: actionRows(a.in_heat_now, 'inHeat', (r) => ({ date: str(r.heat_observed_at) })),
      pregnancyCheck: [
        ...actionRows(a.pregnancy_check_due, 'pregnancyCheck', aiDate),
        ...actionRows(a.pregnancy_recheck_due, 'pregnancyCheck', aiDate, true),
      ],
      // Counted from the date: the server's `days_remaining` stops at 0, which would hide an overdue calving.
      calving: actionRows(a.calving_next_7_days, 'calving', (r) => {
        const date = str(r.expected_date);
        return { date, days: date ? daysFromToday(date, now) : num(r.days_remaining) };
      }),
      dryOff: actionRows(a.dryoff_due_14_days, 'dryOff', (r) => ({ date: str(r.dryoff_target_date) })),
    },
    forecast: list(root.calving_forecast_30_days).flatMap((r) => {
      const who = animal(r);
      if (!who) return [];
      const date = str(r.expected_date);
      return [{ ...who, date, daysLeft: date ? daysFromToday(date, now) : null }];
    }),
  };
}

const STATUSES: readonly string[] = [
  'NOT_ELIGIBLE',
  'POSTPARTUM_WAITING',
  'OPEN',
  'BRED_AWAITING_CONFIRMATION',
  'PREGNANT',
];

export function parseCowPage(raw: unknown, metaArg?: unknown): CowPage {
  const obj = rec(raw);
  const items = list(Array.isArray(raw) ? raw : obj?.items).flatMap((r): CowRow[] => {
    const who = animal(r);
    if (!who) return [];
    const status = str(r.status);
    return [
      {
        ...who,
        status: status && STATUSES.includes(status) ? (status as ReproStatus) : null,
        lastAiDate: str(r.last_ai_date),
        pregnancyChecked: r.pregnancy_checked === true,
        daysOpen: num(r.days_open),
        daysPregnant: num(r.days_pregnant),
        expectedCalvingDate: str(r.expected_calving_date),
      },
    ];
  });
  const meta = rec(metaArg) ?? rec(obj?.meta) ?? {};
  const nextCursor = str(meta.endCursor);
  const hasMore = typeof meta.hasNextPage === 'boolean' ? meta.hasNextPage : nextCursor !== null;
  return { items, nextCursor, hasMore: hasMore && nextCursor !== null };
}

/** Event form keys of `RecordEventModal` the Reproduction screen can open. */
export type ReproRecordKey = 'HEAT' | 'SERVICE' | 'PREG_CHECK' | 'CALVING' | 'DRY_OFF';

export interface RecordAction {
  key: ReproRecordKey;
  permission: 'reproduction.heat' | 'reproduction.create';
}

/** The buttons of one "needs attention" row, primary action last (web parity). */
export const GROUP_ACTIONS: Record<ActionGroup, readonly RecordAction[]> = {
  readyForAi: [{ key: 'SERVICE', permission: 'reproduction.create' }],
  inHeat: [{ key: 'SERVICE', permission: 'reproduction.create' }],
  pregnancyCheck: [
    { key: 'HEAT', permission: 'reproduction.heat' },
    { key: 'PREG_CHECK', permission: 'reproduction.create' },
  ],
  calving: [{ key: 'CALVING', permission: 'reproduction.create' }],
  dryOff: [{ key: 'DRY_OFF', permission: 'reproduction.create' }],
};

export function isReproRecordKey(value: unknown): value is ReproRecordKey {
  return value === 'HEAT' || value === 'SERVICE' || value === 'PREG_CHECK' || value === 'CALVING' || value === 'DRY_OFF';
}
