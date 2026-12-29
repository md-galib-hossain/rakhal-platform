/**
 * Cattle detail model (WP9 & Animal Workspace). Pure: node --test imports this file.
 *
 * Populated by live `/profile`, `/overview`, `/reproduction-summary`, `/health-summary`,
 * `/pedigree`, `/finance`, `/events`, and `/upcoming-events`, or offline from the cached row.
 * Defensive parsing: every field is checked and invalid values fall back to null/defaults.
 */
import { toBadgeCodes, toBadgeTimes, type AnimalBadgeCode, type BadgeTimes } from '../badges/badge-model.ts';
import type { CattleListItem, CattlePhoto } from './cattle-model.ts';
import { ageInMonths } from './cattle-model.ts';

// ---- Overview Types ----
export interface RecentMilkRecord {
  date: string;
  morning_l: number;
  noon_l: number;
  evening_l: number;
  night_l: number;
  total_l: number;
}

export interface BcsRecord {
  date: string;
  score: number;
}

export interface WeightHistoryRecord {
  date: string;
  weight_kg: number;
}

export interface CattleOverviewData {
  aqr_score: number | null;
  avg_daily_yield_7d: number | null;
  last_weight_kg: number | null;
  recent_milk_records: RecentMilkRecord[];
  weight_history: WeightHistoryRecord[];
  bcs_records: BcsRecord[];
}

// ---- Reproduction Types ----
export interface ReproductionSummaryData {
  status: string;
  currentLactation: number;
  dim: number | null;
  totalCalvings: number;
  totalPregnancies: number;
  totalAbortions: number;
  conceptionRate: number | null;
  servicesPerConception: number | null;
  averageCalvingInterval: number | null;
  expectedCalvingDate: string | null;
  daysPregnant: number | null;
  lastBreeding: string | null;
  daysOpen: number | null;
  gestationLength: number | null;
}

// ---- Health Types ----
export interface HealthCaseItem {
  id: string;
  caseCode: string;
  note: string | null;
  condition: string | null;
  careType: string;
  priority: string;
  status: string;
  startDate: string;
  currentStep: number;
  totalSteps: number;
}

export interface ActiveWithdrawalItem {
  id: string;
  kind: 'milk' | 'meat';
  until: string;
  daysLeft: number;
}

export interface HealthSummaryData {
  activeCases: HealthCaseItem[];
  ongoingTreatment: boolean;
  activeWithdrawals: ActiveWithdrawalItem[];
  safetyWithdrawalWarning: boolean;
}

// ---- Pedigree Types ----
export interface PedigreeNode {
  id: string | null;
  name: string | null;
  tag: string | null;
  gender?: string | null;
  farm_name?: string | null;
  is_external?: boolean;
  badgeCodes?: AnimalBadgeCode[];
  badgeTimes?: BadgeTimes;
}

export interface PedigreeOffspringItem {
  id: string;
  name: string | null;
  tag: string;
  gender: string;
  birth_date: string | null;
  farm_name?: string | null;
  badgeCodes?: AnimalBadgeCode[];
  badgeTimes?: BadgeTimes;
}

export interface PedigreeData {
  self: PedigreeNode;
  dam: PedigreeNode | null;
  sire: PedigreeNode | null;
  siblings: PedigreeNode[];
  offspring: PedigreeOffspringItem[];
}

// ---- Finance Types ----
export interface FinanceMonthPoint {
  month: string;
  income: number;
  cost: number;
}

export interface FinanceData {
  period: string;
  total_income: number;
  total_cost: number;
  net_profit: number;
  expense_breakdown: { feed: number; health: number; breeding: number; others: number };
  income_breakdown: { milk_sales: number; calf_sales: number };
  monthly_chart: FinanceMonthPoint[];
}

// ---- Feed Requirement Types ----
export interface FeedRequirementBreakdown {
  dm: Record<string, number>;
  me: Record<string, number>;
  cp: Record<string, number>;
}

export interface FeedRequirementProfile {
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  ne_mcal: number;
  energy_density_mj_per_kg_dm: number;
  cp_pct_of_dm: number;
  rdp_pct: number;
  rup_pct: number;
  ndf_kg: number;
  ndf_max_kg: number;
  adf_kg: number;
  fat_kg: number;
  tdn_kg: number;
  calcium_kg: number | null;
  phosphorus_kg: number | null;
  ca_p_ratio_target: number;
  breakdown?: FeedRequirementBreakdown | null;
}

export interface RequirementOverrideRow {
  id: string;
  cattle_id: string;
  dm_kg: number;
  cp_kg: number;
  me_mj: number;
  ndf_kg: number | null;
  ndf_max_kg: number | null;
  adf_kg: number | null;
  fat_kg: number | null;
  tdn_kg: number | null;
  calcium_kg: number | null;
  phosphorus_kg: number | null;
  rdp_pct: number | null;
  rup_pct: number | null;
  note: string | null;
  dynamic_snapshot: { dm_kg: number; cp_kg: number; me_mj: number; animal_type: string | null };
  effective_from: string;
  effective_to: string | null;
  end_reason: 'REPLACED' | 'TURNED_OFF' | null;
  set_by: string | null;
  set_by_name: string | null;
  ended_by: string | null;
  ended_by_name: string | null;
}

export interface ManualRequirementInfo {
  override_id: string | null;
  set_at: string | null;
  set_by: string | null;
  note: string | null;
  stale: boolean;
  drift: { dm_pct: number; cp_pct: number; me_pct: number };
  animal_type_changed: boolean;
}

export interface ResolvedCowRequirement {
  cattle_id: string;
  source: 'MANUAL' | 'CALCULATED';
  inputs: { weight_kg: number };
  requirements: FeedRequirementProfile;
  dynamic_requirements: FeedRequirementProfile | null;
  manual: ManualRequirementInfo | null;
}

export interface FeedRequirementDetail {
  active: RequirementOverrideRow | null;
  resolved: ResolvedCowRequirement;
  calculated: FeedRequirementProfile;
  last: RequirementOverrideRow | null;
}

export interface FeedProgramLine {
  line_id: string;
  line_type: string;
  name: string;
  kg_per_day: number;
  stock_ok: boolean;
}

export interface CattleFeedProgram {
  assignment_id: string;
  plan_id: string;
  plan_name: string;
  kind: string;
  via: 'INDIVIDUAL' | 'GROUP' | 'HERD';
  group_id: string | null;
  conflict: boolean;
  lines: FeedProgramLine[];
}

export interface ResolvedRationInfo {
  match_level: 'INDIVIDUAL' | 'GROUP' | 'HERD' | null;
  concentration: {
    id: string;
    name: string;
    total_cost_tk: number;
  } | null;
}

export interface DmiComparisonInfo {
  expected_dmi_kg: number;
  actual_dmi_kg: number | null;
  delta_pct: number | null;
  match_level: 'INDIVIDUAL' | 'GROUP' | 'HERD' | null;
}

export interface FeedIntakeTrendPoint {
  date: string;
  offeredKg: number | null;
  refusalKg: number | null;
  netAsFedKg: number | null;
  actualDmKg: number | null;
  isLogged: boolean;
}

export interface FeedIntakeTrendData {
  cattleId: string;
  days: number;
  expectedDmKg: number | null;
  points: FeedIntakeTrendPoint[];
}

// ---- Timeline Types ----
export type EventProvenance = 'RECORDED' | 'HISTORICAL';

export interface TimelineEventItem {
  id: string;
  type: string;
  eventAt: string;
  title: string | null;
  notes: string | null;
  group: 'REPRODUCTION' | 'HEALTH' | 'GROWTH' | 'MOVEMENT' | 'OTHER';
  recordedById: string | null;
  recordedByName: string | null;
  status: string; // e.g. ACTIVE, VOIDED
  payload?: Record<string, unknown> | null;
  detail?: Record<string, unknown> | null;
  data?: Record<string, unknown> | null;
  provenance?: EventProvenance | null;
  sourceEventId?: string | null;
  findings?: string | string[] | null;
  createdAt?: string | null;
}

// ---- Upcoming Event Types ----
export interface UpcomingEventItem {
  id: string;
  kind: string;
  title: string;
  urgency: string;
  actionable: boolean;
  daysUntil: number;
  dueAt: string;
}

// ---- Cow Task Types (GET /tasks?cattleId=...) ----
export type TaskCategory =
  | 'FEEDING'
  | 'HEALTHCARE'
  | 'BREEDING'
  | 'MAINTENANCE'
  | 'MILKING'
  | 'CALF_CARE'
  | 'GENERAL';

export type TaskPriority = 'HIGH' | 'MEDIUM' | 'LOW';

export type TaskStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED' | 'CANCELLED';

export type TaskDisplayStatus = 'pending' | 'in_progress' | 'completed' | 'blocked' | 'cancelled' | 'overdue';

export type TaskRecurrence = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'EVERY_N_DAYS';

export type CowTaskHistoryAction = 'CREATED' | 'UPDATED' | 'COMPLETED' | 'REOPENED' | 'CANCELLED';

export interface CowTaskHistoryItem {
  id: string;
  action: CowTaskHistoryAction;
  actorId: string | null;
  actorName: string | null;
  note: string | null;
  createdAt: string;
}

export interface CowTaskCattleRef {
  id: string;
  tagNumber: string;
  name: string | null;
}

export interface CowTaskItem {
  id: string;
  reference: string;
  name: string;
  details: string | null;
  category: TaskCategory;
  priority: TaskPriority;
  status: TaskStatus;
  displayStatus: TaskDisplayStatus;
  dueAt: string;
  overdueByHours: number | null;
  assignedToId: string | null;
  assignedTo: { id: string; name: string } | null;
  recurring: boolean;
  recurrenceType: TaskRecurrence | null;
  relatedCattleId: string | null;
  cattleIds: string[];
  relatedCattle: CowTaskCattleRef | null;
  cattleTags: CowTaskCattleRef[];
  history: CowTaskHistoryItem[];
  completedAt: string | null;
  completionNote: string | null;
  cancelledAt: string | null;
}

// ---- Phase Bar Types ----
export type PhaseKey = 'calved' | 'vwp' | 'bred' | 'check' | 'due';

export interface PhaseMarker {
  key: PhaseKey;
  pct: number;
  recorded: boolean;
  date: string;
  fromToday: number;
  gap: number | null;
}

export interface PhaseBar {
  markers: PhaseMarker[];
  todayPct: number | null;
}

export type ReproTimelineNode =
  | {
      kind: 'event';
      id: string;
      date: string;
      event: TimelineEventItem;
    }
  | {
      kind: 'milestone';
      id: string;
      date: string;
      phaseKey: PhaseKey;
      marker: PhaseMarker;
    };

// ---- Unified Detail Interface ----
export interface CattleDetail {
  /** Earned badges the farm shows. */
  badgeCodes?: AnimalBadgeCode[];
  badgeTimes?: BadgeTimes;
  id: string;
  photo?: CattlePhoto | null;
  tagNumber: string;
  name: string | null;
  breedName: string | null;
  gender: string | null;
  animalCategory: string | null;
  dateOfBirth: string | null;
  age: { years: number; months: number } | null;
  shedName: string | null;
  herdStatus: string | null;
  productionStatus: string | null;
  healthStatus: string | null;
  reproductiveStatus: string | null;
  motherLabel: string | null;
  fatherLabel: string | null;
  childrenCount: number | null;
  /** From /overview; null offline or when the overview could not be loaded. */
  avgDailyYield7d: number | null;
  lastWeightKg: number | null;
  aqrScore: number | null;
  updatedAt: string | null;

  // Extended Workspace Data
  dim?: number | null;
  lactationStage?: string | null;
  sourceType?: string | null;
  hasMilkHold?: boolean;
  overview?: CattleOverviewData | null;
  reproduction?: ReproductionSummaryData | null;
  health?: HealthSummaryData | null;
  pedigree?: PedigreeData | null;
  finance?: FinanceData | null;
  feedRequirement?: FeedRequirementProfile | null;
  feedRequirementDetail?: FeedRequirementDetail | null;
  feedProgram?: CattleFeedProgram | null;
  resolvedRation?: ResolvedRationInfo | null;
  dmiComparison?: DmiComparisonInfo | null;
  feedIntakeTrend?: FeedIntakeTrendData | null;
  timelineEvents?: TimelineEventItem[];
  upcomingEvents?: UpcomingEventItem[];
  tasks?: CowTaskItem[];
}

// ---- Helpers ----
function rec(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}
function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function bool(value: unknown): boolean {
  return typeof value === 'boolean' ? value : false;
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function parseFindings(value: unknown): string | string[] | null {
  const single = str(value);
  if (single) return single;
  if (!Array.isArray(value)) return null;
  const items = value
    .map((item) => {
      const s = str(item);
      if (s) return s;
      const obj = rec(item);
      if (!obj) return null;
      return str(obj.message) ?? str(obj.label) ?? str(obj.title) ?? str(obj.text) ?? str(obj.note);
    })
    .filter((v): v is string => v !== null);
  return items.length > 0 ? items : null;
}

export function parseLocalDayMs(iso: string): number {
  const day = iso.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return Date.parse(`${day}T00:00:00`);
  }
  return Date.parse(iso);
}

function animalLabel(value: unknown): string | null {
  const animal = rec(value);
  if (!animal) return null;
  const tag = str(animal.tagNumber);
  const name = str(animal.name);
  return tag && name ? `${tag} · ${name}` : (tag ?? name);
}

export function ageFrom(dateOfBirth: string | null, now: number): { years: number; months: number } | null {
  const total = ageInMonths(dateOfBirth, now);
  return total === null ? null : { years: Math.floor(total / 12), months: total % 12 };
}

function readAge(value: unknown, dateOfBirth: string | null, now: number): CattleDetail['age'] {
  const age = rec(value);
  const years = age ? num(age.years) : null;
  const months = age ? num(age.months) : null;
  return years !== null && months !== null ? { years, months } : ageFrom(dateOfBirth, now);
}

export function daysSince(iso: string, now: Date = new Date()): number {
  const then = new Date(iso);
  const a = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dt = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${dt}`;
}

export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const dt = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${dt}`;
}

// ---- Parsers ----
export function parseProfile(raw: unknown, now: number): CattleDetail | null {
  const p = rec(raw);
  const id = p ? str(p.id) : null;
  if (!p || !id) return null;
  const dateOfBirth = str(p.dateOfBirth);
  const repro = rec(p.reproductionProfile);
  const dim = num(p.dim) ?? num(repro?.dim);

  return {
    id,
    tagNumber: str(p.tagNumber) ?? '',
    name: str(p.name),
    breedName: str(rec(p.breed)?.name),
    gender: str(p.gender),
    animalCategory: str(p.animalCategory),
    dateOfBirth,
    age: readAge(p.age, dateOfBirth, now),
    shedName: str(rec(p.shed)?.name),
    herdStatus: str(p.herdStatus),
    productionStatus: str(p.productionStatus),
    healthStatus: str(p.healthStatus),
    reproductiveStatus: str(p.reproductiveStatus) ?? str(repro?.reproductiveStatus),
    motherLabel: animalLabel(p.mother),
    fatherLabel: animalLabel(p.father),
    childrenCount: num(p.childrenCount),
    avgDailyYield7d: null,
    lastWeightKg: num(p.lastWeightKg),
    aqrScore: num(p.aqrScore),
    updatedAt: str(p.updatedAt),
    dim,
    lactationStage: str(p.lactationStage),
    sourceType: str(p.sourceType),
    hasMilkHold: false,
    badgeCodes: toBadgeCodes(p.badge_codes),
    badgeTimes: toBadgeTimes(p.badge_times),
  };
}

export function parseOverview(raw: unknown): CattleOverviewData | null {
  const o = rec(raw);
  if (!o) return null;

  const recent_milk_records: RecentMilkRecord[] = arr(o.recent_milk_records).map((item) => {
    const r = rec(item);
    return {
      date: (str(r?.date) ?? '').slice(0, 10),
      morning_l: num(r?.morning_l) ?? 0,
      noon_l: num(r?.noon_l) ?? 0,
      evening_l: num(r?.evening_l) ?? 0,
      night_l: num(r?.night_l) ?? 0,
      total_l: num(r?.total_l) ?? 0,
    };
  }).filter((r) => Boolean(r.date));

  const weight_history: WeightHistoryRecord[] = arr(o.weight_history).map((item) => {
    const r = rec(item);
    return {
      date: (str(r?.date) ?? '').slice(0, 10),
      weight_kg: num(r?.weight_kg) ?? 0,
    };
  }).filter((r) => Boolean(r.date));

  const bcs_records: BcsRecord[] = arr(o.bcs_records).map((item) => {
    const r = rec(item);
    return {
      date: (str(r?.date) ?? '').slice(0, 10),
      score: num(r?.score) ?? 0,
    };
  }).filter((r) => Boolean(r.date));

  return {
    aqr_score: num(o.aqr_score),
    avg_daily_yield_7d: num(o.avg_daily_yield_7d),
    last_weight_kg: num(o.last_weight_kg),
    recent_milk_records,
    weight_history,
    bcs_records,
  };
}

export function withOverview(detail: CattleDetail, raw: unknown): CattleDetail {
  const overview = parseOverview(raw);
  if (!overview) return detail;
  return {
    ...detail,
    overview,
    avgDailyYield7d: overview.avg_daily_yield_7d ?? detail.avgDailyYield7d,
    lastWeightKg: overview.last_weight_kg ?? detail.lastWeightKg,
    aqrScore: overview.aqr_score ?? detail.aqrScore,
  };
}

export function parseReproductionSummary(raw: unknown): ReproductionSummaryData | null {
  const r = rec(raw);
  if (!r) return null;
  return {
    status: str(r.status) ?? 'OPEN',
    currentLactation: num(r.currentLactation) ?? 0,
    dim: num(r.dim),
    totalCalvings: num(r.totalCalvings) ?? 0,
    totalPregnancies: num(r.totalPregnancies) ?? 0,
    totalAbortions: num(r.totalAbortions) ?? 0,
    conceptionRate: num(r.conceptionRate),
    servicesPerConception: num(r.servicesPerConception),
    averageCalvingInterval: num(r.averageCalvingInterval),
    expectedCalvingDate: str(r.expectedCalvingDate),
    daysPregnant: num(r.daysPregnant),
    lastBreeding: str(r.lastBreeding),
    daysOpen: num(r.daysOpen),
    gestationLength: num(r.gestationLength),
  };
}

export function parseHealthSummary(raw: unknown, today = todayIso()): HealthSummaryData | null {
  const h = rec(raw);
  if (!h) return null;

  const activeCases: HealthCaseItem[] = arr(h.activeCases).map((item) => {
    const c = rec(item);
    return {
      id: str(c?.id) ?? '',
      caseCode: str(c?.caseCode) ?? '',
      note: str(c?.note),
      condition: str(c?.condition),
      careType: str(c?.careType) ?? 'CURATIVE',
      priority: str(c?.priority) ?? 'MEDIUM',
      status: str(c?.status) ?? 'OPEN',
      startDate: str(c?.startDate) ?? '',
      currentStep: num(c?.currentStep) ?? 1,
      totalSteps: num(c?.totalSteps) ?? 1,
    };
  }).filter((c) => Boolean(c.id));

  const activeWithdrawals: ActiveWithdrawalItem[] = [];
  for (const item of arr(h.activeWithdrawals)) {
    const w = rec(item);
    if (!w) continue;
    const milk = str(w.milkWithdrawalUntil)?.slice(0, 10);
    const meat = str(w.meatWithdrawalUntil)?.slice(0, 10);
    if (milk && milk >= today) {
      const daysLeft = Math.round((Date.parse(milk) - Date.parse(today)) / 86_400_000);
      activeWithdrawals.push({ id: `${str(w.id)}-milk`, kind: 'milk', until: milk, daysLeft: Math.max(0, daysLeft) });
    }
    if (meat && meat >= today) {
      const daysLeft = Math.round((Date.parse(meat) - Date.parse(today)) / 86_400_000);
      activeWithdrawals.push({ id: `${str(w.id)}-meat`, kind: 'meat', until: meat, daysLeft: Math.max(0, daysLeft) });
    }
  }

  return {
    activeCases,
    ongoingTreatment: bool(h.ongoingTreatment),
    activeWithdrawals,
    safetyWithdrawalWarning: bool(h.safetyWithdrawalWarning) || activeWithdrawals.length > 0,
  };
}

export function parsePedigreeNode(raw: unknown): PedigreeNode | null {
  const p = rec(raw);
  if (!p) return null;
  return {
    id: str(p.id),
    name: str(p.name),
    tag: str(p.tag) ?? str(p.tagNumber),
    gender: str(p.gender),
    farm_name: str(p.farm_name),
    is_external: bool(p.is_external),
    badgeCodes: toBadgeCodes(p.badge_codes),
    badgeTimes: toBadgeTimes(p.badge_times),
  };
}

export function parsePedigree(raw: unknown): PedigreeData | null {
  const p = rec(raw);
  if (!p) return null;
  const self = parsePedigreeNode(p.self) ?? { id: null, name: null, tag: null };
  const dam = parsePedigreeNode(p.dam);
  const sire = parsePedigreeNode(p.sire);

  const siblings: PedigreeNode[] = arr(p.siblings).map(parsePedigreeNode).filter((s): s is PedigreeNode => s !== null);
  const offspring: PedigreeOffspringItem[] = arr(p.offspring).map((item) => {
    const o = rec(item);
    return {
      id: str(o?.id) ?? '',
      name: str(o?.name),
      tag: str(o?.tag) ?? '',
      gender: str(o?.gender) ?? 'FEMALE',
      birth_date: str(o?.birth_date),
      farm_name: str(o?.farm_name),
      badgeCodes: toBadgeCodes(o?.badge_codes),
      badgeTimes: toBadgeTimes(o?.badge_times),
    };
  }).filter((o) => Boolean(o.id));

  return { self, dam, sire, siblings, offspring };
}

export function parseFinance(raw: unknown): FinanceData | null {
  const f = rec(raw);
  if (!f) return null;

  const expense = rec(f.expense_breakdown) ?? {};
  const income = rec(f.income_breakdown) ?? {};

  const monthly_chart: FinanceMonthPoint[] = arr(f.monthly_chart).map((item) => {
    const m = rec(item);
    return {
      month: str(m?.month) ?? '',
      income: num(m?.income) ?? 0,
      cost: num(m?.cost) ?? 0,
    };
  }).filter((m) => Boolean(m.month));

  return {
    period: str(f.period) ?? '',
    total_income: num(f.total_income) ?? 0,
    total_cost: num(f.total_cost) ?? 0,
    net_profit: num(f.net_profit) ?? 0,
    expense_breakdown: {
      feed: num(expense.feed) ?? 0,
      health: num(expense.health) ?? 0,
      breeding: num(expense.breeding) ?? 0,
      others: num(expense.others) ?? 0,
    },
    income_breakdown: {
      milk_sales: num(income.milk_sales) ?? 0,
      calf_sales: num(income.calf_sales) ?? 0,
    },
    monthly_chart,
  };
}

function parseBreakdownGroup(raw: unknown): Record<string, number> {
  const obj = rec(raw);
  if (!obj) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj)) {
    const n = num(v);
    if (n !== null) out[k] = n;
  }
  return out;
}

function parseBreakdown(raw: unknown): FeedRequirementBreakdown | null {
  const b = rec(raw);
  if (!b) return null;
  return {
    dm: parseBreakdownGroup(b.dm),
    me: parseBreakdownGroup(b.me),
    cp: parseBreakdownGroup(b.cp),
  };
}

function parseRequirementProfileObj(reqObj: Record<string, unknown>): FeedRequirementProfile | null {
  if (typeof reqObj.dm_kg !== 'number') return null;
  return {
    dm_kg: num(reqObj.dm_kg) ?? 0,
    cp_kg: num(reqObj.cp_kg) ?? 0,
    me_mj: num(reqObj.me_mj) ?? 0,
    ne_mcal: num(reqObj.ne_mcal) ?? 0,
    energy_density_mj_per_kg_dm: num(reqObj.energy_density_mj_per_kg_dm) ?? 0,
    cp_pct_of_dm: num(reqObj.cp_pct_of_dm) ?? 0,
    rdp_pct: num(reqObj.rdp_pct) ?? 0,
    rup_pct: num(reqObj.rup_pct) ?? 0,
    ndf_kg: num(reqObj.ndf_kg) ?? 0,
    ndf_max_kg: num(reqObj.ndf_max_kg) ?? 0,
    adf_kg: num(reqObj.adf_kg) ?? 0,
    fat_kg: num(reqObj.fat_kg) ?? 0,
    tdn_kg: num(reqObj.tdn_kg) ?? 0,
    calcium_kg: num(reqObj.calcium_kg),
    phosphorus_kg: num(reqObj.phosphorus_kg),
    ca_p_ratio_target: num(reqObj.ca_p_ratio_target) ?? 0,
    breakdown: parseBreakdown(reqObj.breakdown),
  };
}

export function parseRequirementOverrideRow(raw: unknown): RequirementOverrideRow | null {
  const r = rec(raw);
  const id = r ? str(r.id) : null;
  if (!r || !id) return null;
  const snap = rec(r.dynamic_snapshot);
  const endReasonRaw = str(r.end_reason);
  const end_reason = endReasonRaw === 'REPLACED' || endReasonRaw === 'TURNED_OFF' ? endReasonRaw : null;
  return {
    id,
    cattle_id: str(r.cattle_id) ?? '',
    dm_kg: num(r.dm_kg) ?? 0,
    cp_kg: num(r.cp_kg) ?? 0,
    me_mj: num(r.me_mj) ?? 0,
    ndf_kg: num(r.ndf_kg),
    ndf_max_kg: num(r.ndf_max_kg),
    adf_kg: num(r.adf_kg),
    fat_kg: num(r.fat_kg),
    tdn_kg: num(r.tdn_kg),
    calcium_kg: num(r.calcium_kg),
    phosphorus_kg: num(r.phosphorus_kg),
    rdp_pct: num(r.rdp_pct),
    rup_pct: num(r.rup_pct),
    note: str(r.note),
    dynamic_snapshot: {
      dm_kg: num(snap?.dm_kg) ?? 0,
      cp_kg: num(snap?.cp_kg) ?? 0,
      me_mj: num(snap?.me_mj) ?? 0,
      animal_type: str(snap?.animal_type),
    },
    effective_from: str(r.effective_from) ?? '',
    effective_to: str(r.effective_to),
    end_reason,
    set_by: str(r.set_by),
    set_by_name: str(r.set_by_name),
    ended_by: str(r.ended_by),
    ended_by_name: str(r.ended_by_name),
  };
}

export function parseFeedRequirement(raw: unknown): FeedRequirementProfile | null {
  const r = rec(raw);
  if (!r) return null;
  // May be wrapped in { resolved: { requirements: ... } } or directly { requirements: ... }
  const reqObj = rec(rec(r.resolved)?.requirements) ?? rec(r.requirements) ?? rec(r.calculated) ?? r;
  if (!reqObj) return null;
  return parseRequirementProfileObj(reqObj);
}

export function parseFeedRequirementDetail(raw: unknown): FeedRequirementDetail | null {
  const r = rec(raw);
  if (!r) return null;
  const resolvedObj = rec(r.resolved);
  const reqObj = resolvedObj ? rec(resolvedObj.requirements) : null;
  const resolvedReq = reqObj ? parseRequirementProfileObj(reqObj) : null;
  if (!resolvedObj || !resolvedReq) return null;

  const rawSource = str(resolvedObj.source)?.toUpperCase();
  const source: 'MANUAL' | 'CALCULATED' = rawSource === 'MANUAL' ? 'MANUAL' : 'CALCULATED';
  const dynReqObj = rec(resolvedObj.dynamic_requirements);
  const dynamic_requirements = dynReqObj ? parseRequirementProfileObj(dynReqObj) : null;

  const calcObj = rec(r.calculated);
  const calculated =
    (calcObj ? parseRequirementProfileObj(calcObj) : null) ??
    (source === 'MANUAL' ? dynamic_requirements : resolvedReq) ??
    resolvedReq;

  const inputsObj = rec(resolvedObj.inputs);
  const manualObj = rec(resolvedObj.manual);
  const driftObj = rec(manualObj?.drift);
  const manual: ManualRequirementInfo | null = manualObj
    ? {
        override_id: str(manualObj.override_id),
        set_at: str(manualObj.set_at),
        set_by: str(manualObj.set_by),
        note: str(manualObj.note),
        stale: bool(manualObj.stale),
        drift: {
          dm_pct: num(driftObj?.dm_pct) ?? 0,
          cp_pct: num(driftObj?.cp_pct) ?? 0,
          me_pct: num(driftObj?.me_pct) ?? 0,
        },
        animal_type_changed: bool(manualObj.animal_type_changed),
      }
    : null;

  return {
    active: parseRequirementOverrideRow(r.active),
    resolved: {
      cattle_id: str(resolvedObj.cattle_id) ?? '',
      source,
      inputs: { weight_kg: num(inputsObj?.weight_kg) ?? 0 },
      requirements: resolvedReq,
      dynamic_requirements,
      manual,
    },
    calculated,
    last: parseRequirementOverrideRow(r.last),
  };
}

export function parseRequirementOverrideHistory(raw: unknown): RequirementOverrideRow[] {
  const r = rec(raw);
  const items = r?.items ?? r?.data ?? raw;
  return arr(items)
    .map(parseRequirementOverrideRow)
    .filter((row): row is RequirementOverrideRow => row !== null);
}

function parseMatchLevel(v: unknown): 'INDIVIDUAL' | 'GROUP' | 'HERD' | null {
  const s = str(v)?.toUpperCase();
  if (s === 'INDIVIDUAL' || s === 'GROUP' || s === 'HERD') return s;
  return null;
}

export function parseCattleFeedProgram(raw: unknown): CattleFeedProgram | null {
  const r = rec(raw);
  if (!r) return null;
  const p = rec(r.program);
  if (!p) return null;
  const assignment_id = str(p.assignment_id);
  const plan_id = str(p.plan_id);
  const plan_name = str(p.plan_name);
  if (!assignment_id || !plan_id || !plan_name) return null;
  const via = parseMatchLevel(p.via) ?? 'HERD';
  const lines: FeedProgramLine[] = arr(p.lines)
    .map((item): FeedProgramLine | null => {
      const l = rec(item);
      if (!l) return null;
      const line_id = str(l.line_id);
      const name = str(l.name);
      if (!line_id || !name) return null;
      return {
        line_id,
        line_type: str(l.line_type) ?? 'FEED_ITEM',
        name,
        kg_per_day: num(l.kg_per_day) ?? 0,
        stock_ok: typeof l.stock_ok === 'boolean' ? l.stock_ok : true,
      };
    })
    .filter((l): l is FeedProgramLine => l !== null);

  return {
    assignment_id,
    plan_id,
    plan_name,
    kind: str(p.kind) ?? 'CUSTOM',
    via,
    group_id: str(p.group_id),
    conflict: bool(p.conflict),
    lines,
  };
}

export function parseResolvedRation(raw: unknown): ResolvedRationInfo | null {
  const r = rec(raw);
  if (!r) return null;
  const conc = rec(r.concentration);
  const concId = conc ? str(conc.id) : null;
  const concName = conc ? str(conc.name) : null;
  const totals = conc ? rec(conc.totals) : null;
  return {
    match_level: parseMatchLevel(r.match_level),
    concentration:
      concId && concName
        ? {
            id: concId,
            name: concName,
            total_cost_tk: num(totals?.total_cost_tk) ?? 0,
          }
        : null,
  };
}

export function parseDmiComparison(raw: unknown): DmiComparisonInfo | null {
  const r = rec(raw);
  if (!r) return null;
  const expected = num(r.expected_dmi_kg);
  if (expected === null) return null;
  return {
    expected_dmi_kg: expected,
    actual_dmi_kg: num(r.actual_dmi_kg),
    delta_pct: num(r.delta_pct),
    match_level: parseMatchLevel(r.match_level),
  };
}

export function parseFeedIntakeTrend(raw: unknown): FeedIntakeTrendData | null {
  const r = rec(raw);
  if (!r) return null;
  const cattleId = str(r.cattle_id) ?? str(r.cattleId);
  if (!cattleId) return null;
  const days = num(r.days) ?? 7;
  const expectedDmKg = num(r.expected_dm_kg) ?? num(r.expectedDmKg);
  const points: FeedIntakeTrendPoint[] = [];
  for (const item of arr(r.points)) {
    const p = rec(item);
    if (!p) continue;
    const rawDate = str(p.date);
    if (!rawDate) continue;
    const isLogged =
      typeof p.is_logged === 'boolean'
        ? p.is_logged
        : typeof p.isLogged === 'boolean'
          ? p.isLogged
          : false;
    points.push({
      date: rawDate.slice(0, 10),
      offeredKg: num(p.offered_kg) ?? num(p.offeredKg),
      refusalKg: num(p.refusal_kg) ?? num(p.refusalKg),
      netAsFedKg: num(p.net_as_fed_kg) ?? num(p.netAsFedKg),
      actualDmKg: num(p.actual_dm_kg) ?? num(p.actualDmKg),
      isLogged,
    });
  }
  return { cattleId, days, expectedDmKg, points };
}

export function parseTimelineEvents(raw: unknown): TimelineEventItem[] {
  const data = rec(raw)?.items ?? raw;
  return arr(data).map((item) => {
    const e = rec(item);
    const type = str(e?.type) ?? 'OTHER';
    let group: TimelineEventItem['group'] = 'OTHER';
    if (['HEAT', 'BREEDING', 'SERVICE', 'PREG_CHECK', 'CALVING', 'DRY_OFF', 'ABORTION'].includes(type)) group = 'REPRODUCTION';
    else if (['ILLNESS', 'TREATMENT', 'VACCINATION', 'DEWORMING'].includes(type)) group = 'HEALTH';
    else if (['WEIGHT', 'BCS', 'WEAN', 'CASTRATE'].includes(type)) group = 'GROWTH';
    else if (['MOVEMENT', 'MOVE', 'PEN_CHANGE', 'SHED_CHANGE'].includes(type)) group = 'MOVEMENT';

    const payload = rec(e?.payload);
    const detail = rec(e?.detail) ?? payload;
    const rawProvenance = str(e?.provenance)?.toUpperCase();
    const provenance: EventProvenance | null =
      rawProvenance === 'HISTORICAL' ? 'HISTORICAL' : rawProvenance === 'RECORDED' ? 'RECORDED' : null;

    return {
      id: str(e?.id) ?? '',
      type,
      eventAt: str(e?.eventAt) ?? str(e?.date) ?? '',
      title: str(e?.title) ?? humanize(type),
      notes: str(e?.notes),
      group,
      recordedById: str(e?.recordedById) ?? str(e?.recorded_by_id),
      recordedByName: str(rec(e?.recordedBy)?.name) ?? str(e?.recordedByName),
      status: str(e?.status) ?? 'ACTIVE',
      payload,
      detail,
      data: rec(e?.data),
      provenance,
      sourceEventId: str(e?.sourceEventId) ?? str(e?.source_event_id),
      findings: parseFindings(e?.findings),
      createdAt: str(e?.createdAt) ?? str(e?.created_at),
    };
  }).filter((e) => Boolean(e.id));
}

export function parseUpcomingEvents(raw: unknown): UpcomingEventItem[] {
  const r = rec(raw);
  const data = r?.events ?? rec(r?.data)?.events ?? raw;
  return arr(data).map((item, idx) => {
    const e = rec(item);
    const labelParams = rec(e?.labelParams);
    const refStr = str(e?.ref);
    const kind = str(e?.kind) ?? 'TASK';
    return {
      id: str(e?.id) ?? refStr ?? `${kind}-${idx}`,
      kind,
      title: str(e?.title) ?? str(labelParams?.title) ?? str(e?.name) ?? str(e?.labelKey) ?? refStr ?? humanize(kind),
      urgency: str(e?.urgency) ?? 'NORMAL',
      actionable: bool(e?.actionable ?? true),
      daysUntil: num(e?.daysUntil) ?? 0,
      dueAt: str(e?.dueAt) ?? '',
    };
  });
}

const VALID_CATEGORIES: ReadonlySet<string> = new Set([
  'FEEDING',
  'HEALTHCARE',
  'BREEDING',
  'MAINTENANCE',
  'MILKING',
  'CALF_CARE',
  'GENERAL',
]);
const VALID_PRIORITIES: ReadonlySet<string> = new Set(['HIGH', 'MEDIUM', 'LOW']);
const VALID_STATUSES: ReadonlySet<string> = new Set([
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'BLOCKED',
  'CANCELLED',
]);
const VALID_DISPLAY_STATUSES: ReadonlySet<string> = new Set([
  'pending',
  'in_progress',
  'completed',
  'blocked',
  'cancelled',
  'overdue',
]);
const VALID_RECURRENCES: ReadonlySet<string> = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'EVERY_N_DAYS']);
const VALID_HISTORY_ACTIONS: ReadonlySet<string> = new Set([
  'CREATED',
  'UPDATED',
  'COMPLETED',
  'REOPENED',
  'CANCELLED',
]);

function parseCattleRef(value: unknown): CowTaskCattleRef | null {
  const r = rec(value);
  if (!r) return null;
  const id = str(r.id);
  const tagNumber = str(r.tagNumber);
  if (!id || !tagNumber) return null;
  return { id, tagNumber, name: str(r.name) };
}

export function parseCowTasks(raw: unknown): CowTaskItem[] {
  const r = rec(raw);
  const data = r?.items ?? r?.data ?? r?.tasks ?? raw;
  return arr(data)
    .map((item): CowTaskItem | null => {
      const t = rec(item);
      if (!t) return null;
      const id = str(t.id);
      const name = str(t.name) ?? str(t.title);
      if (!id || !name) return null;

      const rawCategory = str(t.category)?.toUpperCase() ?? 'GENERAL';
      const category = (VALID_CATEGORIES.has(rawCategory) ? rawCategory : 'GENERAL') as TaskCategory;

      const rawPriority = str(t.priority)?.toUpperCase() ?? 'MEDIUM';
      const priority = (VALID_PRIORITIES.has(rawPriority) ? rawPriority : 'MEDIUM') as TaskPriority;

      const rawStatus = str(t.status)?.toUpperCase() ?? 'PENDING';
      const status = (VALID_STATUSES.has(rawStatus) ? rawStatus : 'PENDING') as TaskStatus;

      const rawDisplayStatus = str(t.displayStatus)?.toLowerCase() ?? status.toLowerCase();
      const displayStatus = (
        VALID_DISPLAY_STATUSES.has(rawDisplayStatus) ? rawDisplayStatus : 'pending'
      ) as TaskDisplayStatus;

      const rawRecurrence = str(t.recurrenceType)?.toUpperCase() ?? null;
      const recurrenceType =
        rawRecurrence && VALID_RECURRENCES.has(rawRecurrence) ? (rawRecurrence as TaskRecurrence) : null;

      const assignee = rec(t.assignedTo);
      const assigneeId = str(assignee?.id);
      const assigneeName = str(assignee?.name);
      const assignedTo = assigneeId && assigneeName ? { id: assigneeId, name: assigneeName } : null;

      const cattleTags = arr(t.cattleTags)
        .map(parseCattleRef)
        .filter((c): c is CowTaskCattleRef => c !== null);

      const history = arr(t.history)
        .map((hItem, idx): CowTaskHistoryItem | null => {
          const h = rec(hItem);
          if (!h) return null;
          const rawAction = str(h.action)?.toUpperCase() ?? 'UPDATED';
          const action = (
            VALID_HISTORY_ACTIONS.has(rawAction) ? rawAction : 'UPDATED'
          ) as CowTaskHistoryAction;
          return {
            id: str(h.id) ?? `hist-${idx}`,
            action,
            actorId: str(h.actorId),
            actorName: str(h.actorName),
            note: str(h.note),
            createdAt: str(h.createdAt) ?? '',
          };
        })
        .filter((h): h is CowTaskHistoryItem => h !== null);

      return {
        id,
        reference: str(t.reference) ?? '',
        name,
        details: str(t.details),
        category,
        priority,
        status,
        displayStatus,
        dueAt: str(t.dueAt) ?? '',
        overdueByHours: num(t.overdueByHours),
        assignedToId: str(t.assignedToId) ?? assignedTo?.id ?? null,
        assignedTo,
        recurring: bool(t.recurring),
        recurrenceType,
        relatedCattleId: str(t.relatedCattleId),
        cattleIds: arr(t.cattleIds).filter((v): v is string => typeof v === 'string'),
        relatedCattle: parseCattleRef(t.relatedCattle),
        cattleTags,
        history,
        completedAt: str(t.completedAt),
        completionNote: str(t.completionNote),
        cancelledAt: str(t.cancelledAt),
      };
    })
    .filter((t): t is CowTaskItem => t !== null);
}

export function taskDueDayDiff(dueAt: string, today: string = todayIso()): number | null {
  const dueDay = dueAt.slice(0, 10);
  const normToday = today.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDay) || !/^\d{4}-\d{2}-\d{2}$/.test(normToday)) {
    return null;
  }
  return dayDiff(normToday, dueDay);
}

export function cleanTaskDetails(details: string | null): string | null {
  if (!details) return null;
  const cleaned = details.replace(/^\[LACTATION_ALERT:[^\]]+\]\s*/i, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

export function fromCacheItem(item: CattleListItem, now: number): CattleDetail {
  return {
    id: item.id,
    photo: item.photo ?? null,
    badgeCodes: item.badgeCodes ?? [],
    badgeTimes: item.badgeTimes ?? {},
    tagNumber: item.tagNumber,
    name: item.name,
    breedName: item.breedName,
    gender: item.gender,
    animalCategory: item.animalCategory,
    dateOfBirth: item.dateOfBirth,
    age: ageFrom(item.dateOfBirth, now),
    shedName: item.shedName ?? null,
    herdStatus: item.herdStatus,
    productionStatus: item.productionStatus,
    healthStatus: item.healthStatus,
    reproductiveStatus: item.reproductiveStatus,
    motherLabel: null,
    fatherLabel: null,
    childrenCount: null,
    avgDailyYield7d: null,
    lastWeightKg: item.lastWeightKg ?? null,
    aqrScore: item.aqrScore ?? null,
    updatedAt: item.updatedAt,
    dim: null,
    lactationStage: item.lactationStage ?? null,
    sourceType: null,
    hasMilkHold: false,
  };
}

// ---- Overview Calculations ----
export const DEFAULT_VWP_DAYS = 60;
const PD_CHECK_AFTER_SERVICE = 35;
const GESTATION_DAYS = 283;
const LACTATION_SPAN = 365;

function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function buildPhaseBar(input: {
  today: string;
  dim: number | null;
  lastBreeding: string | null;
  expectedCalvingDate: string | null;
  pregnant: boolean;
  vwpDays?: number;
}): PhaseBar | null {
  const { today, dim, lastBreeding, expectedCalvingDate, pregnant } = input;
  const vwp = input.vwpDays ?? DEFAULT_VWP_DAYS;
  const calvingDate = dim != null ? addDaysIso(today, -dim) : null;
  const served = lastBreeding?.slice(0, 10) ?? null;
  const anchor = calvingDate ?? served;
  if (!anchor) return null;
  const bredDate = served && served >= anchor ? served : null;
  const dueDate = pregnant && expectedCalvingDate ? expectedCalvingDate.slice(0, 10) : bredDate ? addDaysIso(bredDate, GESTATION_DAYS) : null;
  const span = Math.max(dueDate ? dayDiff(anchor, dueDate) : LACTATION_SPAN, dayDiff(anchor, today), 1);
  const at = (date: string) => clamp((dayDiff(anchor, date) / span) * 100);

  const markers: PhaseMarker[] = [];
  const ahead = (date: string) => dayDiff(today, date);
  if (calvingDate) {
    markers.push({ key: 'calved', pct: 0, recorded: true, date: calvingDate, fromToday: ahead(calvingDate), gap: null });
    const vwpEnd = addDaysIso(calvingDate, vwp);
    markers.push({ key: 'vwp', pct: at(vwpEnd), recorded: vwpEnd <= today, date: vwpEnd, fromToday: ahead(vwpEnd), gap: vwp });
  }
  if (bredDate) {
    markers.push({ key: 'bred', pct: at(bredDate), recorded: true, date: bredDate, fromToday: ahead(bredDate), gap: calvingDate ? dayDiff(calvingDate, bredDate) : null });
    const check = addDaysIso(bredDate, PD_CHECK_AFTER_SERVICE);
    markers.push({ key: 'check', pct: at(check), recorded: pregnant || check <= today, date: check, fromToday: ahead(check), gap: PD_CHECK_AFTER_SERVICE });
  }
  if (dueDate) {
    markers.push({ key: 'due', pct: at(dueDate), recorded: false, date: dueDate, fromToday: ahead(dueDate), gap: bredDate ? dayDiff(bredDate, dueDate) : GESTATION_DAYS });
  }
  return { markers, todayPct: calvingDate ? at(today) : null };
}

export function buildReproductionTimeline(input: {
  today: string;
  dim: number | null;
  lastBreeding: string | null;
  expectedCalvingDate: string | null;
  pregnant: boolean;
  events: TimelineEventItem[];
  vwpDays?: number;
}): ReproTimelineNode[] {
  const { today, dim, lastBreeding, expectedCalvingDate, pregnant, events, vwpDays } = input;
  const nodes: ReproTimelineNode[] = [];

  const reproEvents = events.filter(
    (ev) => ev.group === 'REPRODUCTION' && ev.status.toUpperCase() !== 'VOIDED' && ev.eventAt.slice(0, 10).length === 10,
  );

  for (const ev of reproEvents) {
    nodes.push({
      kind: 'event',
      id: ev.id,
      date: ev.eventAt.slice(0, 10),
      event: ev,
    });
  }

  const bar = buildPhaseBar({ today, dim, lastBreeding, expectedCalvingDate, pregnant, vwpDays });
  if (bar) {
    const calvingDate = dim != null ? addDaysIso(today, -dim) : null;
    const servedDate = lastBreeding ? lastBreeding.slice(0, 10) : null;

    const hasCalvingOnCalvingDate =
      calvingDate != null &&
      reproEvents.some((ev) => ev.type === 'CALVING' && ev.eventAt.slice(0, 10) === calvingDate);
    const hasServiceOnLastBreeding =
      servedDate != null &&
      reproEvents.some(
        (ev) => (ev.type === 'BREEDING' || ev.type === 'SERVICE') && ev.eventAt.slice(0, 10) === servedDate,
      );
    const hasPregCheckAfterService =
      servedDate != null &&
      reproEvents.some((ev) => ev.type === 'PREG_CHECK' && ev.eventAt.slice(0, 10) >= servedDate);

    for (const marker of bar.markers) {
      if (marker.key === 'calved' && hasCalvingOnCalvingDate) continue;
      if (marker.key === 'bred' && hasServiceOnLastBreeding) continue;
      if (marker.key === 'check' && hasPregCheckAfterService) continue;
      nodes.push({
        kind: 'milestone',
        id: `milestone-${marker.key}-${marker.date}`,
        date: marker.date,
        phaseKey: marker.key,
        marker,
      });
    }
  }

  nodes.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    if (a.kind !== b.kind) return a.kind === 'event' ? -1 : 1;
    if (a.kind === 'event' && b.kind === 'event') {
      const byTime = a.event.eventAt.localeCompare(b.event.eventAt);
      if (byTime !== 0) return byTime;
    }
    return a.id.localeCompare(b.id);
  });

  return nodes;
}

export function calvingsShown(totalCalvings: number | null | undefined, dim: number | null): number {
  return Math.max(totalCalvings ?? 0, dim != null ? 1 : 0);
}

export interface MilkDayPoint {
  date: string;
  totalL: number;
}

export function milkFigures(records: { date: string; total_l: number }[], today: string) {
  const normToday = today.slice(0, 10);
  const byDate = new Map<string, number>();
  for (const r of records) {
    const d = r.date.slice(0, 10);
    if (!d) continue;
    byDate.set(d, (byDate.get(d) ?? 0) + (Number.isFinite(r.total_l) ? r.total_l : 0));
  }
  const weekStart = addDaysIso(normToday, -6);
  let weekTotal = 0;
  for (const [d, total] of byDate.entries()) {
    if (d >= weekStart && d <= normToday) {
      weekTotal += total;
    }
  }
  const series: number[] = [];
  const days: MilkDayPoint[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDaysIso(normToday, -i);
    const totalL = byDate.get(d) ?? 0;
    series.push(totalL);
    days.push({ date: d, totalL });
  }
  return {
    series,
    days,
    today: byDate.get(normToday) ?? null,
    weekTotal,
    hasData: records.length > 0,
  };
}

export interface FeedIntakeSummary {
  todayDmKg: number | null;
  avg7dDmKg: number | null;
  todayNetAsFedKg: number | null;
  avg7dNetAsFedKg: number | null;
  hasData: boolean;
}

/**
 * Summarize 7-day feed intake, averaging ONLY days where `isLogged === true`
 * so unlogged days are never treated as 0.
 */
export function feedIntakeSummary(
  trend: FeedIntakeTrendData | null | undefined,
  today: string,
): FeedIntakeSummary {
  if (!trend || trend.points.length === 0) {
    return {
      todayDmKg: null,
      avg7dDmKg: null,
      todayNetAsFedKg: null,
      avg7dNetAsFedKg: null,
      hasData: false,
    };
  }
  const normToday = today.slice(0, 10);
  const logged = trend.points.filter((p) => p.isLogged);
  const todayPoint = logged.find((p) => p.date.slice(0, 10) === normToday) ?? null;

  const dmVals = logged
    .map((p) => p.actualDmKg)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const asFedVals = logged
    .map((p) => p.netAsFedKg)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const avg7dDmKg =
    dmVals.length > 0 ? dmVals.reduce((acc, v) => acc + v, 0) / dmVals.length : null;
  const avg7dNetAsFedKg =
    asFedVals.length > 0 ? asFedVals.reduce((acc, v) => acc + v, 0) / asFedVals.length : null;

  return {
    todayDmKg: todayPoint?.actualDmKg ?? null,
    avg7dDmKg,
    todayNetAsFedKg: todayPoint?.netAsFedKg ?? null,
    avg7dNetAsFedKg,
    hasData: logged.length > 0 && (avg7dDmKg !== null || avg7dNetAsFedKg !== null),
  };
}

export function weightTrend(history: { date: string; weight_kg: number }[], today: string) {
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const series = sorted.map((p) => p.weight_kg);
  if (sorted.length < 2) return { series, delta30: null as number | null };
  const last = sorted[sorted.length - 1];
  const from = addDaysIso(today, -30);
  const base = sorted.find((p) => p.date >= from && p !== last) ?? sorted[sorted.length - 2];
  return { series, delta30: Math.round(((last?.weight_kg ?? 0) - (base?.weight_kg ?? 0)) * 10) / 10 };
}

export function overviewCards(cattle: { gender: string | null; animalCategory: string | null; productionStatus: string | null }) {
  const female = cattle.gender === 'FEMALE';
  return {
    reproduction: female && (cattle.animalCategory === 'HEIFER' || cattle.animalCategory === 'COW'),
    milk: female && (cattle.animalCategory === 'COW' || cattle.productionStatus != null),
  };
}

export function humanize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}
