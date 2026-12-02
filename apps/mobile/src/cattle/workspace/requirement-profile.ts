/**
 * Shared 5-section nutrient profile definition, formatting, derived math, and form validation
 * for the animal Feeding tab and Manual Requirement Override sheet.
 */
import type { MessageKey } from '../../i18n/messages.ts';
import type { FeedRequirementProfile, RequirementOverrideRow } from '../cattle-detail-model.ts';

export type EditableKey =
  | 'dmKg'
  | 'meMj'
  | 'cpKg'
  | 'rdpPct'
  | 'rupPct'
  | 'ndfKg'
  | 'ndfMaxKg'
  | 'adfKg'
  | 'fatKg'
  | 'tdnKg'
  | 'calciumKg'
  | 'phosphorusKg';

export type ProfileFormValues = Record<EditableKey, string> & { note: string };

export type NumericReqKey = Exclude<keyof FeedRequirementProfile, 'breakdown'>;

export interface InputRow {
  kind: 'input';
  labelKey: MessageKey;
  unit: string;
  formKey: EditableKey;
  reqKey: NumericReqKey;
  rowKey: keyof RequirementOverrideRow;
}

export interface DerivedRow {
  kind: 'derived';
  labelKey: MessageKey;
  unit: string;
  reqKey: NumericReqKey;
  live: (v: Record<EditableKey, number>, calculated: FeedRequirementProfile) => number | null;
}

export type ProfileRow = InputRow | DerivedRow;

export interface ProfileSection {
  key: 'intake' | 'protein' | 'fibre' | 'digestible' | 'minerals';
  titleKey: MessageKey;
  rows: ProfileRow[];
}

const input = (
  labelKey: MessageKey,
  unit: string,
  formKey: EditableKey,
  reqKey: NumericReqKey,
  rowKey: keyof RequirementOverrideRow,
): InputRow => ({ kind: 'input', labelKey, unit, formKey, reqKey, rowKey });

export const PROFILE_SECTIONS: readonly ProfileSection[] = [
  {
    key: 'intake',
    titleKey: 'cattle.workspace.feeding.intakeEnergy',
    rows: [
      input('cattle.workspace.feeding.dmi', 'kg', 'dmKg', 'dm_kg', 'dm_kg'),
      input('cattle.workspace.feeding.me', 'MJ', 'meMj', 'me_mj', 'me_mj'),
      {
        kind: 'derived',
        labelKey: 'cattle.workspace.feeding.nel',
        unit: 'Mcal',
        reqKey: 'ne_mcal',
        live: (v, c) => (c.me_mj > 0 ? (v.meMj * c.ne_mcal) / c.me_mj : null),
      },
      {
        kind: 'derived',
        labelKey: 'cattle.workspace.feeding.density',
        unit: 'MJ/kg DM',
        reqKey: 'energy_density_mj_per_kg_dm',
        live: (v) => (v.dmKg > 0 ? v.meMj / v.dmKg : null),
      },
    ],
  },
  {
    key: 'protein',
    titleKey: 'cattle.workspace.feeding.protein',
    rows: [
      input('cattle.workspace.feeding.cp', 'kg', 'cpKg', 'cp_kg', 'cp_kg'),
      {
        kind: 'derived',
        labelKey: 'cattle.workspace.feeding.proteinShare',
        unit: '% DM',
        reqKey: 'cp_pct_of_dm',
        live: (v) => (v.dmKg > 0 ? (v.cpKg / v.dmKg) * 100 : null),
      },
      input('cattle.workspace.feeding.rdp', '% CP', 'rdpPct', 'rdp_pct', 'rdp_pct'),
      input('cattle.workspace.feeding.rup', '% CP', 'rupPct', 'rup_pct', 'rup_pct'),
    ],
  },
  {
    key: 'fibre',
    titleKey: 'cattle.workspace.feeding.fibreFat',
    rows: [
      input('cattle.workspace.feeding.ndf', 'kg', 'ndfKg', 'ndf_kg', 'ndf_kg'),
      input('cattle.workspace.feeding.ndfMax', 'kg', 'ndfMaxKg', 'ndf_max_kg', 'ndf_max_kg'),
      input('cattle.workspace.feeding.adf', 'kg', 'adfKg', 'adf_kg', 'adf_kg'),
      input('cattle.workspace.feeding.fat', 'kg', 'fatKg', 'fat_kg', 'fat_kg'),
    ],
  },
  {
    key: 'digestible',
    titleKey: 'cattle.workspace.feeding.digestible',
    rows: [input('cattle.workspace.feeding.tdn', 'kg', 'tdnKg', 'tdn_kg', 'tdn_kg')],
  },
  {
    key: 'minerals',
    titleKey: 'cattle.workspace.feeding.minerals',
    rows: [
      input('cattle.workspace.feeding.ca', 'kg', 'calciumKg', 'calcium_kg', 'calcium_kg'),
      input('cattle.workspace.feeding.p', 'kg', 'phosphorusKg', 'phosphorus_kg', 'phosphorus_kg'),
      {
        kind: 'derived',
        labelKey: 'cattle.workspace.feeding.caPRatio',
        unit: ': 1',
        reqKey: 'ca_p_ratio_target',
        live: (v) => (v.phosphorusKg > 0 ? v.calciumKg / v.phosphorusKg : null),
      },
    ],
  },
];

export const INPUT_ROWS: InputRow[] = PROFILE_SECTIONS.flatMap((s) => s.rows).filter(
  (r): r is InputRow => r.kind === 'input',
);

export function fmtNutrient(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return Number(n.toFixed(2)).toString();
}

export function asField(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export function diffPct(manual: number | null | undefined, calculated: number | null | undefined): number | null {
  if (manual == null || calculated == null || !Number.isFinite(manual) || calculated === 0) return null;
  return ((manual - calculated) / calculated) * 100;
}

export function formatChangePct(pct: number | null): string {
  if (pct === null) return '';
  return `${pct > 0 ? '+' : ''}${Math.round(pct)}%`;
}

export function formDefaults(
  calculated: FeedRequirementProfile,
  base: { row: RequirementOverrideRow | null; resolved: FeedRequirementProfile | null; note?: string | null },
): ProfileFormValues {
  const out = { note: base.note ?? '' } as ProfileFormValues;
  for (const r of INPUT_ROWS) {
    const fromRow = base.row ? (base.row[r.rowKey] as number | null) : null;
    const fromResolved = base.row?.effective_to === null ? base.resolved?.[r.reqKey] : null;
    const v = fromRow ?? fromResolved ?? calculated[r.reqKey] ?? 0;
    out[r.formKey] = asField(typeof v === 'number' ? v : 0);
  }
  return out;
}

export function parseFormNumbers(values: ProfileFormValues): Record<EditableKey, number> {
  const nums = {} as Record<EditableKey, number>;
  for (const r of INPUT_ROWS) {
    const raw = values[r.formKey]?.trim() ?? '';
    nums[r.formKey] = raw === '' ? NaN : Number(raw);
  }
  return nums;
}

export function validateOverrideForm(values: ProfileFormValues): Partial<Record<EditableKey, MessageKey>> {
  const errors: Partial<Record<EditableKey, MessageKey>> = {};
  const setErr = (k: EditableKey, code: 'required' | 'dmRange' | 'meRange' | 'cpPositive' | 'cpBelowDm' | 'positive' | 'belowDm' | 'nonNegative' | 'pctRange' | 'ndfMaxBelowNdf' | 'mineralsBelowDm') => {
    if (!errors[k]) errors[k] = `cattle.workspace.feeding.form.error.${code}`;
  };

  for (const r of INPUT_ROWS) {
    if (values[r.formKey].trim() === '') {
      setErr(r.formKey, 'required');
    }
  }

  const nums = parseFormNumbers(values);
  const dm = nums.dmKg;
  const cp = nums.cpKg;
  const me = nums.meMj;

  if (!errors.dmKg && !(dm >= 0.5 && dm <= 40)) setErr('dmKg', 'dmRange');
  if (!errors.meMj && !(me >= 5 && me <= 400)) setErr('meMj', 'meRange');
  if (!errors.cpKg) {
    if (!(cp > 0)) setErr('cpKg', 'cpPositive');
    else if (dm >= 0.5 && cp >= dm) setErr('cpKg', 'cpBelowDm');
  }

  for (const key of ['ndfKg', 'ndfMaxKg', 'adfKg', 'fatKg', 'tdnKg'] as const) {
    if (errors[key]) continue;
    const n = nums[key];
    if (!Number.isFinite(n) || !(n > 0)) setErr(key, 'positive');
    else if (dm >= 0.5 && n >= dm) setErr(key, 'belowDm');
  }

  for (const key of ['calciumKg', 'phosphorusKg'] as const) {
    if (!errors[key] && !(nums[key] >= 0)) setErr(key, 'nonNegative');
  }

  for (const key of ['rdpPct', 'rupPct'] as const) {
    if (!errors[key] && !(nums[key] >= 0 && nums[key] <= 100)) setErr(key, 'pctRange');
  }

  if (!errors.ndfKg && !errors.ndfMaxKg && nums.ndfMaxKg < nums.ndfKg) {
    setErr('ndfMaxKg', 'ndfMaxBelowNdf');
  }

  if (!errors.calciumKg && !errors.phosphorusKg && dm >= 0.5 && nums.calciumKg + nums.phosphorusKg >= dm) {
    setErr('calciumKg', 'mineralsBelowDm');
  }

  return errors;
}
