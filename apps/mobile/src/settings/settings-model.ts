/**
 * Follow-up reminder rules and role permissions (T-20261226-galib-01). Pure: node --test imports it.
 * Behaviour follows the web (`features/settings`): a rule is saved with one PUT of the changed rules only, and an
 * offset equal to the default is sent as `null`. Role grants are edited as concrete `resource.action` keys.
 */
import type { MessageKey } from '../i18n/messages.ts';

export interface FollowUpRule {
  ruleKey: string;
  title: string;
  enabled: boolean;
  defaultOn: boolean;
  offsetDays: number | null;
  defaultOffsetDays: number | null;
}

export interface RuleEdit {
  enabled?: boolean;
  /** `null` = the field is empty; saved as the rule's default. */
  offsetDays?: number | null;
}

export type RuleEdits = Record<string, RuleEdit>;

export interface RuleUpdate {
  ruleKey: string;
  enabled: boolean;
  offsetDays: number | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const days = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export function parseRules(data: unknown): FollowUpRule[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    const r = record(item);
    if (!r || typeof r.ruleKey !== 'string') return [];
    return [
      {
        ruleKey: r.ruleKey,
        title: typeof r.title === 'string' ? r.title : r.ruleKey,
        enabled: r.enabled === true,
        defaultOn: r.defaultOn === true,
        offsetDays: days(r.offsetDays),
        defaultOffsetDays: days(r.defaultOffsetDays),
      },
    ];
  });
}

/** Values of a rule once the unsaved edits are applied. */
export function effectiveRule(rule: FollowUpRule, edit: RuleEdit | undefined): { enabled: boolean; offsetDays: number | null } {
  return {
    enabled: edit?.enabled ?? rule.enabled,
    offsetDays: edit?.offsetDays !== undefined ? edit.offsetDays : rule.offsetDays,
  };
}

export function changedRules(rules: readonly FollowUpRule[], edits: RuleEdits): RuleUpdate[] {
  return rules.flatMap((rule) => {
    const now = effectiveRule(rule, edits[rule.ruleKey]);
    // An empty field counts as the default only here, so the screen never refills it mid-typing.
    const value = now.offsetDays ?? rule.defaultOffsetDays;
    if (now.enabled === rule.enabled && value === rule.offsetDays) return [];
    const offsetDays = value === rule.defaultOffsetDays ? null : value;
    return [{ ruleKey: rule.ruleKey, enabled: now.enabled, offsetDays }];
  });
}

/** Edits that put every rule back to its default. Nothing is sent until the user saves. */
export function defaultEdits(rules: readonly FollowUpRule[]): RuleEdits {
  return Object.fromEntries(rules.map((r) => [r.ruleKey, { enabled: r.defaultOn, offsetDays: r.defaultOffsetDays }]));
}

export function isAtDefault(rules: readonly FollowUpRule[], edits: RuleEdits): boolean {
  return rules.every((rule) => {
    const now = effectiveRule(rule, edits[rule.ruleKey]);
    return now.enabled === rule.defaultOn && (now.offsetDays ?? rule.defaultOffsetDays) === rule.defaultOffsetDays;
  });
}

const RULE_LABELS: Record<string, MessageKey> = {
  BREEDING_TO_PREG_CHECK: 'followUps.rule.pregCheck',
  PREG_POSITIVE_TO_DRY_OFF: 'followUps.rule.dryOff',
  PREG_POSITIVE_TO_CALVING_WATCH: 'followUps.rule.calvingWatch',
  CALVING_TO_VWP_END: 'followUps.rule.readyToBreed',
  SUSPECTED_TO_RECHECK: 'followUps.rule.recheck',
  VACCINATION_NEXT_DOSE: 'followUps.rule.nextDose',
  HEAT_TO_BREED_SUGGESTION: 'followUps.rule.breedAfterHeat',
};

/** Null for a rule this app does not know yet: the caller shows the server's title. */
export function ruleLabelKey(ruleKey: string): MessageKey | null {
  return RULE_LABELS[ruleKey] ?? null;
}

export interface ResourceActions {
  resource: string;
  actions: string[];
}

export interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  editable: boolean;
  memberCount: number;
  /** Concrete `resource.action` keys, wildcards already expanded. */
  keys: string[];
}

export type TemplateBase = 'manager' | 'worker';

export interface RoleList {
  roles: Role[];
  catalogue: ResourceActions[];
  templates: { base: TemplateBase; keys: string[] }[];
}

function matrixKeys(matrix: unknown): string[] {
  return Object.entries(record(matrix) ?? {}).flatMap(([resource, actions]) =>
    Object.entries(record(actions) ?? {}).flatMap(([action, granted]) => (granted === true ? [`${resource}.${action}`] : [])),
  );
}

export function parseRoleList(data: unknown): RoleList | null {
  const body = record(data);
  if (!body || !Array.isArray(body.roles) || !Array.isArray(body.catalogue)) return null;
  return {
    roles: body.roles.flatMap((item) => {
      const r = record(item);
      if (!r || typeof r.id !== 'string' || typeof r.name !== 'string') return [];
      return [
        {
          id: r.id,
          name: r.name,
          description: typeof r.description === 'string' && r.description !== '' ? r.description : null,
          isSystem: r.is_system === true,
          editable: r.editable === true,
          memberCount: typeof r.member_count === 'number' ? r.member_count : 0,
          keys: matrixKeys(r.matrix),
        },
      ];
    }),
    catalogue: body.catalogue.flatMap((item) => {
      const r = record(item);
      return r && typeof r.resource === 'string' ? [{ resource: r.resource, actions: strings(r.actions) }] : [];
    }),
    templates: (Array.isArray(body.templates) ? body.templates : []).flatMap((item) => {
      const r = record(item);
      if (!r || (r.base !== 'manager' && r.base !== 'worker')) return [];
      return [{ base: r.base, keys: strings(r.permission_keys) }];
    }),
  };
}

export function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((k) => b.has(k));
}

const RESOURCE_LABELS: Record<string, MessageKey> = {
  dashboard: 'roles.resource.dashboard',
  cattle: 'roles.resource.cattle',
  reproduction: 'roles.resource.reproduction',
  milk: 'roles.resource.milk',
  feed: 'roles.resource.feed',
  healthcare: 'roles.resource.healthcare',
  calf: 'roles.resource.calf',
  inventory: 'roles.resource.inventory',
  finance: 'roles.resource.finance',
  sales: 'roles.resource.sales',
  purchasing: 'roles.resource.purchasing',
  task: 'roles.resource.task',
  reports: 'roles.resource.reports',
  scoreboard: 'roles.resource.scoreboard',
  activity: 'roles.resource.activity',
  settings: 'roles.resource.settings',
  notification: 'roles.resource.notification',
  team: 'roles.resource.team',
  subscription: 'roles.resource.subscription',
  referral: 'roles.resource.referral',
  media: 'roles.resource.media',
};

const ACTION_LABELS: Record<string, MessageKey> = {
  read: 'roles.action.read',
  create: 'roles.action.create',
  update: 'roles.action.update',
  delete: 'roles.action.delete',
  bcs: 'roles.action.bcs',
  archive: 'roles.action.archive',
  bulk: 'roles.action.bulk',
  dispose: 'roles.action.dispose',
  hold: 'roles.action.hold',
  event: 'roles.action.event',
  'event.void': 'roles.action.eventVoid',
  heat: 'roles.action.heat',
  log: 'roles.action.log',
  'withholding-override': 'roles.action.withholdingOverride',
  'quality.create': 'roles.action.qualityCreate',
  'quality.read': 'roles.action.qualityRead',
  'distribution-log': 'roles.action.distributionLog',
  'report-sickness': 'roles.action.reportSickness',
  'log-treatment': 'roles.action.logTreatment',
  'close-case': 'roles.action.closeCase',
  'log-feeding': 'roles.action.logFeeding',
  void: 'roles.action.void',
  billing: 'roles.action.billing',
  accounts: 'roles.action.accounts',
  transfer: 'roles.action.transfer',
  reverse: 'roles.action.reverse',
  accounting: 'roles.action.accounting',
  complete: 'roles.action.complete',
  assign: 'roles.action.assign',
  schedule: 'roles.action.schedule',
  join: 'roles.action.join',
  'team-manage': 'roles.action.teamManage',
  'roles-manage': 'roles.action.rolesManage',
  'milk-sessions-manage': 'roles.action.milkSessionsManage',
  manage: 'roles.action.manage',
  upload: 'roles.action.upload',
  invite: 'roles.action.invite',
  remove: 'roles.action.remove',
};

export const resourceLabelKey = (resource: string): MessageKey | null => RESOURCE_LABELS[resource] ?? null;
export const actionLabelKey = (action: string): MessageKey | null => ACTION_LABELS[action] ?? null;
