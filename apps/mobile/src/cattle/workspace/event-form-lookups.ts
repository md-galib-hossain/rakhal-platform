/**
 * Shared lookups and payload builders for single (`RecordEventModal`) and bulk (`BulkEventModal`) event forms.
 * Zero React Native imports in pure builder helpers so logic stays clean and reusable.
 */
import { useEffect, useState } from 'react';
import type { ApiClient } from '@rakhal/api-client';
import type { CacheEntity } from '../../offline/pull.ts';

export interface InventoryMedicineOption {
  id: string;
  name: string;
  unitSymbol: string | null;
  currentStock: number | null;
}

export interface ShedOption {
  id: string;
  name: string;
  code: string | null;
}

export interface CustomEventTypeOption {
  id: string;
  name: string;
  category: string | null;
}

/** One entry of the merged system+farm unit catalogue (`GET /inventory/units`). */
export interface UnitOption {
  symbol: string;
  name: string;
  dimension: string | null;
}

export interface TreatmentPayloadInput {
  eventType: 'TREATMENT' | 'VACCINATION' | 'DEWORMING';
  outsideInventory: boolean;
  medicineId: string;
  medicineName: string;
  doseAmount: string;
  doseUnit: string;
  route: string;
  condition?: string;
  vetCost?: string;
  nextDoseDays?: string;
  notes?: string;
}

export function buildTreatmentPayload(input: TreatmentPayloadInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    route: input.route || undefined,
    notes: input.notes?.trim() || undefined,
  };

  if (input.outsideInventory) {
    payload.outsideInventory = true;
    payload.medicineName = input.medicineName.trim();
  } else {
    payload.medicineId = input.medicineId;
    if (input.medicineName.trim()) {
      payload.medicineName = input.medicineName.trim();
    }
  }

  const parsedDose = Number.parseFloat(input.doseAmount);
  if (Number.isFinite(parsedDose) && parsedDose > 0) {
    payload.doseAmount = parsedDose;
    if (input.doseUnit.trim()) payload.doseUnit = input.doseUnit.trim();
  }

  if (input.eventType === 'TREATMENT' && input.condition?.trim()) {
    payload.condition = input.condition.trim();
  }

  const parsedCost = Number.parseFloat(input.vetCost ?? '');
  if (Number.isFinite(parsedCost) && parsedCost >= 0) {
    payload.vetCost = parsedCost;
  }

  const parsedNextDays = Number.parseInt(input.nextDoseDays ?? '', 10);
  if (Number.isFinite(parsedNextDays) && parsedNextDays > 0) {
    payload.nextDoseDays = parsedNextDays;
  }

  return payload;
}

export function parseSymptomsList(raw: string): string[] | undefined {
  const items = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return items.length > 0 ? items : undefined;
}

function asArray(val: unknown): unknown[] {
  if (Array.isArray(val)) return val;
  if (val && typeof val === 'object' && Array.isArray((val as { items?: unknown[] }).items)) {
    return (val as { items: unknown[] }).items;
  }
  return [];
}

function normalizeSheds(rows: unknown[]): ShedOption[] {
  const out: ShedOption[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.id === 'string' && typeof rec.name === 'string') {
      out.push({ id: rec.id, name: rec.name, code: typeof rec.code === 'string' ? rec.code : null });
    }
  }
  return out;
}

function normalizeMedicines(rows: unknown[]): InventoryMedicineOption[] {
  const out: InventoryMedicineOption[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
    const unitRec = rec.unit && typeof rec.unit === 'object' ? (rec.unit as Record<string, unknown>) : null;
    const unitSymbol =
      typeof unitRec?.symbol === 'string'
        ? unitRec.symbol
        : typeof unitRec?.name === 'string'
          ? unitRec.name
          : null;
    const currentStock = typeof rec.currentStock === 'number' && Number.isFinite(rec.currentStock) ? rec.currentStock : null;
    out.push({ id: rec.id, name: rec.name, unitSymbol, currentStock });
  }
  return out;
}

function normalizeCustomTypes(rows: unknown[]): CustomEventTypeOption[] {
  const out: CustomEventTypeOption[] = [];
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
    out.push({
      id: rec.id,
      name: rec.name,
      category: typeof rec.category === 'string' ? rec.category : null,
    });
  }
  return out;
}

/**
 * `GET /inventory/units` rows (`UnitResponseDto`: id, name, symbol, dimension COUNT|WEIGHT|VOLUME,
 * ...). The catalogue merges system + farm units, so the same symbol can appear twice — keep the
 * first row per symbol so the picker never lists a duplicate option.
 */
export function normalizeUnits(rows: unknown[]): UnitOption[] {
  const out: UnitOption[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.symbol !== 'string' || typeof rec.name !== 'string') continue;
    if (seen.has(rec.symbol)) continue;
    seen.add(rec.symbol);
    out.push({
      symbol: rec.symbol,
      name: rec.name,
      dimension: typeof rec.dimension === 'string' ? rec.dimension : null,
    });
  }
  return out;
}

export function useEventFormLookups(
  visible: boolean,
  client: ApiClient,
  readCache: (entity: CacheEntity, options?: { limit?: number }) => Promise<Record<string, unknown>[]>,
  isOnline: boolean,
) {
  const [medicines, setMedicines] = useState<InventoryMedicineOption[]>([]);
  const [sheds, setSheds] = useState<ShedOption[]>([]);
  const [customTypes, setCustomTypes] = useState<CustomEventTypeOption[]>([]);
  const [units, setUnits] = useState<UnitOption[]>([]);

  useEffect(() => {
    if (!visible) return;
    let active = true;

    void (async () => {
      try {
        const cachedSheds = await readCache('sheds', { limit: 100 });
        if (active && cachedSheds.length > 0) {
          setSheds(normalizeSheds(cachedSheds));
        } else if (active && isOnline) {
          const res = await client.get<unknown>('/sheds');
          if (active) setSheds(normalizeSheds(asArray(res.data)));
        }
      } catch {
        // Offline / cache unavailable
      }

      if (!isOnline) return;

      const [medRes, customRes, unitRes] = await Promise.allSettled([
        client.get<unknown>('/inventory/medicines', { query: { limit: 100, status: 'active' } }),
        client.get<unknown>('/animal-events/custom-types'),
        // No `limit` query: ListUnitQueryDto only accepts `dimension` / `includeArchived`
        // (ValidationPipe forbids non-whitelisted params), and the catalogue is small.
        client.get<unknown>('/inventory/units'),
      ]);

      if (!active) return;
      if (medRes.status === 'fulfilled') {
        setMedicines(normalizeMedicines(asArray(medRes.value.data)));
      }
      if (customRes.status === 'fulfilled') {
        setCustomTypes(normalizeCustomTypes(asArray(customRes.value.data)));
      }
      if (unitRes.status === 'fulfilled') {
        // On failure the list stays empty: the form keeps the current doseUnit (no hard-fail offline).
        setUnits(normalizeUnits(asArray(unitRes.value.data)));
      }
    })();

    return () => {
      active = false;
    };
  }, [visible, client, readCache, isOnline]);

  return { medicines, sheds, customTypes, units };
}
