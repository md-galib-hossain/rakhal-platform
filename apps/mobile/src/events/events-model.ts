/**
 * Pure domain model for the Mobile Events Hub (no React / React Native imports).
 * Covers all 24 AnimalEventTypes, permission-aware grouping, offline animal picker filtering,
 * and farm-wide GET /animal-events response parsing.
 */
import { fromCacheItem, type CattleDetail } from '../cattle/cattle-detail-model.ts';
import type { CattleListItem } from '../cattle/cattle-model.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { can, type Permission } from '../permissions/can.ts';

export const ANIMAL_EVENT_TYPES = [
  'HEAT',
  'BREEDING',
  'PREG_CHECK',
  'CALVING',
  'ABORTION',
  'DRY_OFF',
  'ILLNESS',
  'TREATMENT',
  'VACCINATION',
  'DEWORMING',
  'WEIGHT',
  'BCS',
  'WEANING',
  'CASTRATION',
  'ENTER_FATTENING',
  'LEAVE_FATTENING',
  'MOVE',
  'SOLD',
  'DIED',
  'CULLED',
  'NOTE',
  'HOOF_TRIM',
  'DEHORN',
  'CUSTOM',
] as const;

export type AnimalEventTypeKey = (typeof ANIMAL_EVENT_TYPES)[number];

export type EventGroupKey = 'HEALTH' | 'REPRODUCTION' | 'GROWTH' | 'MOVEMENT' | 'OTHER';

export const EVENT_GROUPS_ORDER: readonly EventGroupKey[] = [
  'HEALTH',
  'REPRODUCTION',
  'GROWTH',
  'MOVEMENT',
  'OTHER',
];

export const EVENT_GROUP_LABEL_KEYS: Record<EventGroupKey, MessageKey> = {
  HEALTH: 'events.group.health',
  REPRODUCTION: 'events.group.reproduction',
  GROWTH: 'events.group.growth',
  MOVEMENT: 'events.group.movement',
  OTHER: 'events.group.other',
};

export interface EventCatalogueItem {
  type: AnimalEventTypeKey;
  group: EventGroupKey;
  labelKey: MessageKey;
  permission: Permission;
  /** Key expected by RecordEventModal (`SERVICE` for `BREEDING`). */
  recordEventKey: string;
  /** True for types supporting per-animal `values` in POST /animal-events/bulk. */
  supportsPerAnimalValues: boolean;
}

export const EVENT_CATALOGUE_ITEMS: readonly EventCatalogueItem[] = [
  // Health
  { type: 'ILLNESS', group: 'HEALTH', labelKey: 'events.type.illness', permission: 'healthcare.report-sickness', recordEventKey: 'ILLNESS', supportsPerAnimalValues: false },
  { type: 'TREATMENT', group: 'HEALTH', labelKey: 'events.type.treatment', permission: 'healthcare.log-treatment', recordEventKey: 'TREATMENT', supportsPerAnimalValues: false },
  { type: 'VACCINATION', group: 'HEALTH', labelKey: 'events.type.vaccination', permission: 'healthcare.log-treatment', recordEventKey: 'VACCINATION', supportsPerAnimalValues: false },
  { type: 'DEWORMING', group: 'HEALTH', labelKey: 'events.type.deworming', permission: 'healthcare.log-treatment', recordEventKey: 'DEWORMING', supportsPerAnimalValues: false },
  { type: 'HOOF_TRIM', group: 'HEALTH', labelKey: 'events.type.hoofTrim', permission: 'cattle.update', recordEventKey: 'HOOF_TRIM', supportsPerAnimalValues: false },
  { type: 'DEHORN', group: 'HEALTH', labelKey: 'events.type.dehorn', permission: 'cattle.update', recordEventKey: 'DEHORN', supportsPerAnimalValues: false },

  // Reproduction
  { type: 'HEAT', group: 'REPRODUCTION', labelKey: 'events.type.heat', permission: 'reproduction.heat', recordEventKey: 'HEAT', supportsPerAnimalValues: false },
  { type: 'BREEDING', group: 'REPRODUCTION', labelKey: 'events.type.breeding', permission: 'reproduction.create', recordEventKey: 'SERVICE', supportsPerAnimalValues: false },
  { type: 'PREG_CHECK', group: 'REPRODUCTION', labelKey: 'events.type.pregCheck', permission: 'reproduction.create', recordEventKey: 'PREG_CHECK', supportsPerAnimalValues: true },
  { type: 'CALVING', group: 'REPRODUCTION', labelKey: 'events.type.calving', permission: 'reproduction.create', recordEventKey: 'CALVING', supportsPerAnimalValues: false },
  { type: 'ABORTION', group: 'REPRODUCTION', labelKey: 'events.type.abortion', permission: 'reproduction.create', recordEventKey: 'ABORTION', supportsPerAnimalValues: false },
  { type: 'DRY_OFF', group: 'REPRODUCTION', labelKey: 'events.type.dryOff', permission: 'reproduction.create', recordEventKey: 'DRY_OFF', supportsPerAnimalValues: false },

  // Growth
  { type: 'WEIGHT', group: 'GROWTH', labelKey: 'events.type.weight', permission: 'cattle.update', recordEventKey: 'WEIGHT', supportsPerAnimalValues: true },
  { type: 'BCS', group: 'GROWTH', labelKey: 'events.type.bcs', permission: 'cattle.bcs', recordEventKey: 'BCS', supportsPerAnimalValues: true },
  { type: 'WEANING', group: 'GROWTH', labelKey: 'events.type.weaning', permission: 'calf.update', recordEventKey: 'WEANING', supportsPerAnimalValues: false },
  { type: 'CASTRATION', group: 'GROWTH', labelKey: 'events.type.castration', permission: 'cattle.update', recordEventKey: 'CASTRATION', supportsPerAnimalValues: false },
  { type: 'ENTER_FATTENING', group: 'GROWTH', labelKey: 'events.type.enterFattening', permission: 'cattle.update', recordEventKey: 'ENTER_FATTENING', supportsPerAnimalValues: false },
  { type: 'LEAVE_FATTENING', group: 'GROWTH', labelKey: 'events.type.leaveFattening', permission: 'cattle.update', recordEventKey: 'LEAVE_FATTENING', supportsPerAnimalValues: false },

  // Movement
  { type: 'MOVE', group: 'MOVEMENT', labelKey: 'events.type.move', permission: 'cattle.update', recordEventKey: 'MOVE', supportsPerAnimalValues: false },
  { type: 'SOLD', group: 'MOVEMENT', labelKey: 'events.type.sold', permission: 'cattle.dispose', recordEventKey: 'SOLD', supportsPerAnimalValues: false },
  { type: 'DIED', group: 'MOVEMENT', labelKey: 'events.type.died', permission: 'cattle.dispose', recordEventKey: 'DIED', supportsPerAnimalValues: false },
  { type: 'CULLED', group: 'MOVEMENT', labelKey: 'events.type.culled', permission: 'cattle.dispose', recordEventKey: 'CULLED', supportsPerAnimalValues: false },

  // Other
  { type: 'NOTE', group: 'OTHER', labelKey: 'events.type.note', permission: 'cattle.update', recordEventKey: 'NOTE', supportsPerAnimalValues: false },
  { type: 'CUSTOM', group: 'OTHER', labelKey: 'events.type.custom', permission: 'cattle.update', recordEventKey: 'CUSTOM', supportsPerAnimalValues: false },
];

export interface EventCatalogueSection {
  group: EventGroupKey;
  labelKey: MessageKey;
  items: EventCatalogueItem[];
}

export function permittedEventsByGroup(
  granted: readonly Permission[] | null | undefined,
): EventCatalogueSection[] {
  if (!granted || granted.length === 0) return [];
  const sections: EventCatalogueSection[] = [];
  for (const group of EVENT_GROUPS_ORDER) {
    const items = EVENT_CATALOGUE_ITEMS.filter(
      (item) => item.group === group && can(granted, item.permission),
    );
    if (items.length > 0) {
      sections.push({
        group,
        labelKey: EVENT_GROUP_LABEL_KEYS[group],
        items,
      });
    }
  }
  return sections;
}

export function eventTypeLabelKey(type: string): MessageKey {
  const found = EVENT_CATALOGUE_ITEMS.find((item) => item.type === type);
  return found ? found.labelKey : 'events.type.note';
}

export function eventGroupForType(type: string): EventGroupKey {
  const found = EVENT_CATALOGUE_ITEMS.find((item) => item.type === type);
  return found ? found.group : 'OTHER';
}

// ---- Animal Picker Helpers ----

export interface PickerShed {
  id: string;
  name: string;
}

export interface PickerGroup {
  id: string;
  name: string;
}

export function parsePickerSheds(rows: readonly Record<string, unknown>[]): PickerShed[] {
  const out: PickerShed[] = [];
  for (const row of rows) {
    const id = typeof row.id === 'string' && row.id ? row.id : null;
    const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null;
    if (id && name) out.push({ id, name });
  }
  return out;
}

export function parsePickerGroups(rows: readonly Record<string, unknown>[]): PickerGroup[] {
  const out: PickerGroup[] = [];
  for (const row of rows) {
    const id = typeof row.id === 'string' && row.id ? row.id : null;
    const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null;
    if (id && name) out.push({ id, name });
  }
  return out;
}

export interface PickerFilterOptions {
  search?: string;
  shedId?: string | null;
  groupId?: string | null;
}

export function filterPickerAnimals(
  animals: readonly CattleListItem[],
  opts: PickerFilterOptions,
): CattleListItem[] {
  const q = (opts.search ?? '').trim().toLowerCase();
  const shedId = opts.shedId || null;
  const groupId = opts.groupId || null;

  return animals.filter((cow) => {
    if (shedId && cow.shedId !== shedId) return false;
    if (groupId && (!cow.groupIds || !cow.groupIds.includes(groupId))) return false;
    if (q) {
      const tag = cow.tagNumber.toLowerCase();
      const name = (cow.name ?? '').toLowerCase();
      if (!tag.includes(q) && !name.includes(q)) return false;
    }
    return true;
  });
}

export function toCattleDetailForEvent(item: CattleListItem, now = Date.now()): CattleDetail {
  return fromCacheItem(item, now);
}

// ---- Farm-Wide Event History (GET /animal-events) ----

export interface FarmEventItem {
  id: string;
  cattleId: string;
  cattleTag: string;
  cattleName: string | null;
  shedName: string | null;
  type: string;
  group: EventGroupKey;
  eventAt: string;
  status: 'ACTIVE' | 'VOIDED';
  notes: string | null;
  batchId: string | null;
  createdByName: string | null;
}

export interface FarmEventsPage {
  items: FarmEventItem[];
  nextCursor: string | null;
  hasMore: boolean;
}

function asText(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

function normalizeGroup(v: unknown, type: string): EventGroupKey {
  if (v === 'HEALTH' || v === 'REPRODUCTION' || v === 'GROWTH' || v === 'MOVEMENT' || v === 'OTHER') {
    return v;
  }
  if (v === 'MOVE') return 'MOVEMENT';
  return eventGroupForType(type);
}

export function parseFarmEventItem(raw: unknown): FarmEventItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = asText(r.id);
  const cattleId = asText(r.cattleId);
  const type = asText(r.type);
  const eventAt = asText(r.eventAt);
  if (!id || !cattleId || !type || !eventAt) return null;

  const cattle =
    r.cattle && typeof r.cattle === 'object' && !Array.isArray(r.cattle)
      ? (r.cattle as Record<string, unknown>)
      : {};
  const createdBy =
    r.createdBy && typeof r.createdBy === 'object' && !Array.isArray(r.createdBy)
      ? (r.createdBy as Record<string, unknown>)
      : {};

  return {
    id,
    cattleId,
    cattleTag: asText(cattle.tagNumber) ?? '—',
    cattleName: asText(cattle.name),
    shedName: asText(cattle.shedName),
    type,
    group: normalizeGroup(r.group, type),
    eventAt,
    status: r.status === 'VOIDED' ? 'VOIDED' : 'ACTIVE',
    notes: asText(r.notes),
    batchId: asText(r.batchId),
    createdByName: asText(createdBy.name),
  };
}

export function parseFarmEventsPage(raw: unknown): FarmEventsPage {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { items: [], nextCursor: null, hasMore: false };
  }
  const obj = raw as Record<string, unknown>;
  const listRaw = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.items)
      ? obj.items
      : [];
  const items: FarmEventItem[] = [];
  for (const row of listRaw) {
    const parsed = parseFarmEventItem(row);
    if (parsed) items.push(parsed);
  }
  const meta =
    obj.meta && typeof obj.meta === 'object' && !Array.isArray(obj.meta)
      ? (obj.meta as Record<string, unknown>)
      : {};
  const nextCursor = asText(meta.nextCursor) ?? asText(obj.nextCursor);
  const hasMore = Boolean(meta.hasMore ?? nextCursor);
  return { items, nextCursor, hasMore };
}
