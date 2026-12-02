/**
 * Modal to batch record events for multiple selected animals via POST /animal-events/bulk.
 * Supports all 24 AnimalEventTypes, shared payload + per-animal values (WEIGHT, BCS, PREG_CHECK),
 * skipIneligible / allOrNothing mode, ?dryRun=true preview, and Idempotency-Key.
 * Zero drop shadows (ADR-007 compliant).
 */
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { applyDigits, farmDayKey } from '@rakhal/domain';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import {
  EVENT_CATALOGUE_ITEMS,
  parsePickerSheds,
  type AnimalEventTypeKey,
  type PickerShed,
} from '../events/events-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { parseLocalDayMs } from './cattle-detail-model.ts';
import { CalendarClockIcon, ChevronRightIcon } from './CattleIcons.tsx';
import type { CattleListItem } from './cattle-model.ts';

export interface BulkEventModalProps {
  visible: boolean;
  onClose: () => void;
  selectedIds: string[];
  selectedAnimals?: CattleListItem[];
  initialEventType?: AnimalEventTypeKey | null;
  onSuccess: (message: string) => void;
  testID?: string;
}

type BulkMode = 'skipIneligible' | 'allOrNothing';
type PregResult = 'PREGNANT' | 'NOT_PREGNANT' | 'INCONCLUSIVE';

interface DryRunRow {
  cattleId: string;
  tagNumber: string;
  status: 'CREATED' | 'ELIGIBLE' | 'SKIPPED' | 'BLOCKED';
  reason?: string;
}

interface DryRunResponse {
  dryRun?: boolean;
  requested?: number;
  saved?: number;
  skipped?: number;
  results?: DryRunRow[];
}

const CONDITIONS = [
  { id: 'MASTITIS', labelEn: 'Mastitis', labelBn: 'ওলান প্রদাহ' },
  { id: 'FEVER', labelEn: 'Fever', labelBn: 'জ্বর' },
  { id: 'LAMENESS', labelEn: 'Lameness', labelBn: 'খুড়া রোগ' },
  { id: 'METRITIS', labelEn: 'Metritis', labelBn: 'জরায়ু প্রদাহ' },
  { id: 'KETOSIS', labelEn: 'Ketosis', labelBn: 'কিটোসিস' },
  { id: 'MILK_FEVER', labelEn: 'Milk Fever', labelBn: 'মিল্ক ফিভার' },
  { id: 'INJURY', labelEn: 'Injury', labelBn: 'আঘাত' },
  { id: 'OTHER', labelEn: 'Other', labelBn: 'অন্যান্য' },
] as const;

const SEVERITIES = [
  { id: 'LOW', labelEn: 'Low', labelBn: 'কম' },
  { id: 'MEDIUM', labelEn: 'Medium', labelBn: 'মাঝারি' },
  { id: 'HIGH', labelEn: 'High', labelBn: 'বেশি' },
  { id: 'CRITICAL', labelEn: 'Critical', labelBn: 'মারাত্মক' },
] as const;

const ROUTES = ['IM', 'SC', 'ORAL', 'IV', 'TOPICAL', 'OTHER'] as const;

const PER_ANIMAL_TYPES = new Set<AnimalEventTypeKey>(['WEIGHT', 'BCS', 'PREG_CHECK']);
const BULK_EVENT_OPTIONS = EVENT_CATALOGUE_ITEMS.filter((opt) => opt.bulkFeasible);

function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function BulkEventModal({
  visible,
  onClose,
  selectedIds,
  selectedAnimals,
  initialEventType = null,
  onSuccess,
  testID = 'bulk-event-modal',
}: BulkEventModalProps) {
  const { colors, tokens } = useTheme();
  const { t, locale, digits } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const sync = useSync();

  const resolvedInitialType: AnimalEventTypeKey =
    initialEventType && BULK_EVENT_OPTIONS.some((o) => o.type === initialEventType)
      ? initialEventType
      : 'VACCINATION';

  const [eventType, setEventType] = useState<AnimalEventTypeKey>(resolvedInitialType);
  const [customDate, setCustomDate] = useState(() => farmDayKey(Date.now()));
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [eventHour, setEventHour] = useState<number>(() => new Date().getHours());
  const [eventMinute, setEventMinute] = useState<number>(() => new Date().getMinutes());
  const [condition, setCondition] = useState<string>('MASTITIS');
  const [severity, setSeverity] = useState<string>('MEDIUM');
  const [symptoms, setSymptoms] = useState('');
  const [medicineName, setMedicineName] = useState('');
  const [doseAmount, setDoseAmount] = useState('10');
  const [doseUnit, setDoseUnit] = useState('ml');
  const [route, setRoute] = useState<string>('IM');
  const [weightKg, setWeightKg] = useState('');
  const [bcsScore, setBcsScore] = useState('3.0');
  const [pregResult, setPregResult] = useState<PregResult>('PREGNANT');
  const [targetShedId, setTargetShedId] = useState<string | null>(null);
  const [sheds, setSheds] = useState<PickerShed[]>([]);
  const [notes, setNotes] = useState('');

  const [mode, setMode] = useState<BulkMode>('skipIneligible');
  const [usePerAnimal, setUsePerAnimal] = useState(() => PER_ANIMAL_TYPES.has(resolvedInitialType));
  const [perAnimalText, setPerAnimalText] = useState<Record<string, string>>({});
  const [perAnimalPreg, setPerAnimalPreg] = useState<Record<string, PregResult>>({});

  const [previewing, setPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<DryRunResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      const now = new Date();
      setEventType(resolvedInitialType);
      setUsePerAnimal(PER_ANIMAL_TYPES.has(resolvedInitialType));
      setCustomDate(farmDayKey(now.getTime()));
      setDatePickerOpen(false);
      setEventHour(now.getHours());
      setEventMinute(now.getMinutes());
      setPreviewResult(null);
      setError(null);
    }
  }, [visible, resolvedInitialType]);

  useEffect(() => {
    if (!visible || !sync.ready) return;
    let active = true;
    void sync
      .readCache('sheds')
      .then((rows) => {
        if (active) setSheds(parsePickerSheds(rows));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visible, sync]);

  const animalLabelById = useMemo(() => {
    const map = new Map<string, string>();
    if (selectedAnimals) {
      for (const cow of selectedAnimals) {
        map.set(cow.id, cow.name ? `${cow.tagNumber} · ${cow.name}` : cow.tagNumber);
      }
    }
    return map;
  }, [selectedAnimals]);

  if (!visible) return null;

  const resetForm = () => {
    const now = new Date();
    setEventType(resolvedInitialType);
    setCustomDate(farmDayKey(now.getTime()));
    setDatePickerOpen(false);
    setEventHour(now.getHours());
    setEventMinute(now.getMinutes());
    setCondition('MASTITIS');
    setSeverity('MEDIUM');
    setSymptoms('');
    setMedicineName('');
    setDoseAmount('10');
    setDoseUnit('ml');
    setRoute('IM');
    setWeightKg('');
    setBcsScore('3.0');
    setPregResult('PREGNANT');
    setTargetShedId(null);
    setNotes('');
    setMode('skipIneligible');
    setUsePerAnimal(PER_ANIMAL_TYPES.has(resolvedInitialType));
    setPerAnimalText({});
    setPerAnimalPreg({});
    setPreviewResult(null);
    setError(null);
  };

  const formatTimeDisplay = (hour: number, minute: number): string => {
    const period = hour >= 12 ? t('picker.pm') : t('picker.am');
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    const hh = applyDigits(String(h12).padStart(2, '0'), digits);
    const mm = applyDigits(String(minute).padStart(2, '0'), digits);
    return `${hh}:${mm} ${period}`;
  };

  const resolveEventDate = (): string => {
    const now = new Date();
    const [y, m, d] = customDate.split('-').map(Number);
    const target =
      y && m && d
        ? new Date(y, m - 1, d)
        : new Date(now.getFullYear(), now.getMonth(), now.getDate());
    target.setHours(eventHour, eventMinute, 0, 0);
    return target.toISOString();
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const buildRequestBody = (): {
    body?: Record<string, unknown>;
    validationError?: string;
  } => {
    const payload: Record<string, unknown> = {};
    let values: Record<string, Record<string, unknown>> | undefined;

    if (eventType === 'ILLNESS') {
      payload.condition = condition;
      payload.severity = severity;
      if (symptoms.trim()) payload.symptoms = symptoms.trim();
    } else if (
      eventType === 'VACCINATION' ||
      eventType === 'DEWORMING' ||
      eventType === 'TREATMENT'
    ) {
      if (!medicineName.trim()) {
        return { validationError: t('cattle.eventForm.error.medicineRequired') };
      }
      payload.medicineName = medicineName.trim();
      payload.doseAmount = parseFloat(doseAmount) || 1;
      payload.doseUnit = doseUnit.trim() || 'ml';
      payload.route = route;
    } else if (eventType === 'WEIGHT') {
      if (!usePerAnimal) {
        const parsedWeight = parseFloat(weightKg);
        if (isNaN(parsedWeight) || parsedWeight <= 0) {
          return { validationError: t('cattle.eventForm.error.weightRequired') };
        }
        payload.weightKg = parsedWeight;
      } else {
        const fallback = parseFloat(weightKg);
        if (!isNaN(fallback) && fallback > 0) payload.weightKg = fallback;
        values = {};
        for (const id of selectedIds) {
          const val = parseFloat(perAnimalText[id] ?? '');
          if (!isNaN(val) && val > 0) {
            values[id] = { weightKg: val };
          } else if (isNaN(fallback) || fallback <= 0) {
            return { validationError: t('cattle.eventForm.error.weightRequired') };
          }
        }
        if (Object.keys(values).length === 0) values = undefined;
      }
    } else if (eventType === 'BCS') {
      if (!usePerAnimal) {
        const parsedBcs = parseFloat(bcsScore);
        if (isNaN(parsedBcs) || parsedBcs < 1 || parsedBcs > 5) {
          return { validationError: 'Valid BCS (1.0 - 5.0) is required' };
        }
        payload.score = parsedBcs;
      } else {
        const fallback = parseFloat(bcsScore);
        if (!isNaN(fallback) && fallback >= 1 && fallback <= 5) payload.score = fallback;
        values = {};
        for (const id of selectedIds) {
          const val = parseFloat(perAnimalText[id] ?? '');
          if (!isNaN(val) && val >= 1 && val <= 5) {
            values[id] = { score: val };
          } else if (isNaN(fallback) || fallback < 1 || fallback > 5) {
            return { validationError: 'Valid BCS (1.0 - 5.0) is required' };
          }
        }
        if (Object.keys(values).length === 0) values = undefined;
      }
    } else if (eventType === 'PREG_CHECK') {
      payload.result = pregResult;
      if (usePerAnimal) {
        values = {};
        for (const id of selectedIds) {
          const res = perAnimalPreg[id];
          if (res) values[id] = { result: res };
        }
        if (Object.keys(values).length === 0) values = undefined;
      }
    } else if (eventType === 'MOVE') {
      if (targetShedId) payload.shedId = targetShedId;
    } else if (eventType === 'NOTE') {
      if (notes.trim()) payload.text = notes.trim();
    }

    return {
      body: {
        type: eventType,
        eventAt: resolveEventDate(),
        cattleIds: selectedIds,
        payload,
        ...(values ? { values } : {}),
        mode,
        notes: notes.trim() || undefined,
      },
    };
  };

  const handleDryRun = async () => {
    if (selectedIds.length === 0) return;
    const { body, validationError } = buildRequestBody();
    if (validationError || !body) {
      setError(validationError ?? t('cattle.bulk.event.error'));
      return;
    }
    setPreviewing(true);
    setError(null);
    setPreviewResult(null);
    try {
      const res = await client.post<DryRunResponse>('/animal-events/bulk?dryRun=true', body);
      setPreviewResult(res?.data ?? { requested: selectedIds.length, skipped: 0, results: [] });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('cattle.bulk.event.error');
      setError(msg);
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmit = async () => {
    if (selectedIds.length === 0) return;
    const { body, validationError } = buildRequestBody();
    if (validationError || !body) {
      setError(validationError ?? t('cattle.bulk.event.error'));
      return;
    }
    setSubmitting(true);
    setError(null);

    try {
      const idempotencyKey = generateIdempotencyKey();
      const res = await client.post<{
        saved?: number;
        skipped?: number;
      }>('/animal-events/bulk', body, {
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
      });

      const savedCount = res?.data?.saved ?? selectedIds.length;
      const skippedCount = res?.data?.skipped ?? 0;
      const msg = t('cattle.bulk.event.success', {
        saved: format.numberSafe(savedCount),
        skipped: format.numberSafe(skippedCount),
      });

      handleClose();
      onSuccess(msg);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('cattle.bulk.event.error');
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const supportsPerAnimal = PER_ANIMAL_TYPES.has(eventType);
  const previewRows = previewResult?.results ?? [];
  const previewSkipped = previewRows.filter((r) => r.status === 'SKIPPED' || r.status === 'BLOCKED');
  const previewEligibleCount =
    (previewResult?.requested ?? selectedIds.length) -
    (previewResult?.skipped ?? previewSkipped.length);

  return (
    <>
    <SheetModal visible={visible} onRequestClose={handleClose} testID={testID}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: tokens.spacing.sm,
        }}
      >
        <SheetTitle>
          {t('cattle.bulk.event.title', { count: format.numberSafe(selectedIds.length) })}
        </SheetTitle>
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('cattle.bulk.cancel')}
          pressedStyle="overlay"
          onPress={handleClose}
          style={{
            width: 34,
            height: 34,
            borderRadius: tokens.radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.muted,
          }}
        >
          <Glyph name="close" size={16} color="foreground" />
        </PressableSurface>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.xl }}
      >
        {error ? (
          <View
            testID="bulk-event-error"
            style={{
              padding: tokens.spacing.sm,
              borderRadius: tokens.radius.sm,
              backgroundColor: colors.destructiveTint,
              borderWidth: 1,
              borderColor: colors.destructive,
            }}
          >
            <Text role="caption" color="destructiveText">
              {error}
            </Text>
          </View>
        ) : null}

        {/* 1. Event Type Selector (bulk-feasible only) */}
        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
            {t('cattle.bulk.event.type')}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={{ alignItems: 'center', paddingHorizontal: 4, paddingVertical: 4, gap: 8 }}
          >
            {BULK_EVENT_OPTIONS.map((opt) => {
              const active = eventType === opt.type;
              const label = t(opt.labelKey);
              return (
                <PressableSurface
                  key={opt.type}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  pressedStyle="overlay"
                  onPress={() => {
                    setEventType(opt.type);
                    setUsePerAnimal(PER_ANIMAL_TYPES.has(opt.type));
                    setPreviewResult(null);
                  }}
                  testID={`bulk-event-type-${opt.type}`}
                  style={{
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    borderRadius: tokens.radius.sm,
                    backgroundColor: active ? colors.primary : colors.card,
                    borderWidth: 1,
                    borderColor: active ? colors.primaryEdge : colors.border,
                    minHeight: 44,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    role="label"
                    color={active ? 'primaryForeground' : 'foreground'}
                    style={{ fontWeight: active ? '700' : '500', fontSize: 13 }}
                  >
                    {label}
                  </Text>
                </PressableSurface>
              );
            })}
          </ScrollView>
        </View>

        {/* Date & Time Picker Trigger */}
        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
            {t('cattle.eventForm.dateTime')}
          </Text>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('cattle.eventForm.dateTime')}
            pressedStyle="overlay"
            testID="bulk-date-picker-trigger"
            onPress={() => setDatePickerOpen(true)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              minHeight: 48,
              paddingHorizontal: tokens.spacing.md,
              borderRadius: tokens.radius.md,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm, flex: 1 }}>
              <CalendarClockIcon size={18} color={colors.primary} />
              <Text
                role="body"
                style={{ fontWeight: '600', color: colors.foreground }}
                numberOfLines={1}
              >
                {`${format.dateSafe(parseLocalDayMs(customDate))} · ${formatTimeDisplay(eventHour, eventMinute)}`}
              </Text>
            </View>
            <ChevronRightIcon size={18} color={colors.mutedForeground} />
          </PressableSurface>
        </View>

        {/* 2. Specific Event Fields */}
        {eventType === 'ILLNESS' ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('cattle.bulk.event.condition')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
                {CONDITIONS.map((cond) => {
                  const active = condition === cond.id;
                  const label = locale === 'bn' ? cond.labelBn : cond.labelEn;
                  return (
                    <PressableSurface
                      key={cond.id}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      pressedStyle="overlay"
                      onPress={() => setCondition(cond.id)}
                      testID={`bulk-condition-${cond.id}`}
                      style={{
                        paddingVertical: 6,
                        paddingHorizontal: tokens.spacing.sm,
                        borderRadius: tokens.radius.sm,
                        backgroundColor: active ? colors.successTint : colors.card,
                        borderWidth: 1,
                        borderColor: active ? colors.primaryEdge : colors.border,
                        minHeight: 36,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        role="caption"
                        color={active ? 'primary' : 'foreground'}
                        style={{ fontWeight: active ? '700' : '500', fontSize: 12 }}
                      >
                        {label}
                      </Text>
                    </PressableSurface>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('cattle.bulk.event.severity')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {SEVERITIES.map((sev) => {
                  const active = severity === sev.id;
                  const label = locale === 'bn' ? sev.labelBn : sev.labelEn;
                  return (
                    <PressableSurface
                      key={sev.id}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      pressedStyle="overlay"
                      onPress={() => setSeverity(sev.id)}
                      testID={`bulk-severity-${sev.id}`}
                      style={{
                        flexGrow: 1,
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        borderRadius: tokens.radius.sm,
                        backgroundColor: active ? colors.primary : colors.card,
                        borderWidth: 1,
                        borderColor: active ? colors.primaryEdge : colors.border,
                        minHeight: 44,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        role="caption"
                        color={active ? 'primaryForeground' : 'foreground'}
                        style={{ fontWeight: active ? '700' : '500', fontSize: 12 }}
                      >
                        {label}
                      </Text>
                    </PressableSurface>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('cattle.bulk.event.symptoms')}
              </Text>
              <TextInput
                value={symptoms}
                onChangeText={setSymptoms}
                placeholder="Optional symptoms..."
                placeholderTextColor={colors.mutedForeground}
                style={{
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  borderRadius: tokens.radius.sm,
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs + 2,
                  color: colors.foreground,
                  fontSize: 14,
                  minHeight: 44,
                }}
              />
            </View>
          </View>
        ) : null}

        {eventType === 'VACCINATION' || eventType === 'DEWORMING' || eventType === 'TREATMENT' ? (
          <View style={{ gap: tokens.spacing.sm }}>
            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('cattle.bulk.event.medicine')}
              </Text>
              <TextInput
                value={medicineName}
                onChangeText={setMedicineName}
                placeholder="e.g. FMD Vaccine, Albendazole"
                placeholderTextColor={colors.mutedForeground}
                testID="bulk-medicine-input"
                style={{
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  borderRadius: tokens.radius.sm,
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs + 2,
                  color: colors.foreground,
                  fontSize: 14,
                  minHeight: 44,
                }}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
              <View style={{ flex: 1, gap: tokens.spacing.xs }}>
                <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                  {t('cattle.bulk.event.doseAmount')}
                </Text>
                <TextInput
                  value={doseAmount}
                  onChangeText={setDoseAmount}
                  keyboardType="numeric"
                  style={{
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    borderRadius: tokens.radius.sm,
                    paddingHorizontal: tokens.spacing.sm,
                    paddingVertical: tokens.spacing.xs + 2,
                    color: colors.foreground,
                    fontSize: 14,
                    minHeight: 44,
                  }}
                />
              </View>
              <View style={{ flex: 1, gap: tokens.spacing.xs }}>
                <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                  {t('cattle.bulk.event.doseUnit')}
                </Text>
                <TextInput
                  value={doseUnit}
                  onChangeText={setDoseUnit}
                  style={{
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    borderRadius: tokens.radius.sm,
                    paddingHorizontal: tokens.spacing.sm,
                    paddingVertical: tokens.spacing.xs + 2,
                    color: colors.foreground,
                    fontSize: 14,
                    minHeight: 44,
                  }}
                />
              </View>
            </View>

            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
                {t('cattle.bulk.event.route')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
                {ROUTES.map((r) => {
                  const active = route === r;
                  return (
                    <PressableSurface
                      key={r}
                      accessibilityRole="button"
                      pressedStyle="overlay"
                      onPress={() => setRoute(r)}
                      style={{
                        paddingVertical: 6,
                        paddingHorizontal: tokens.spacing.sm,
                        borderRadius: tokens.radius.sm,
                        backgroundColor: active ? colors.primary : colors.card,
                        borderWidth: 1,
                        borderColor: active ? colors.primaryEdge : colors.border,
                        minHeight: 36,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        role="caption"
                        color={active ? 'primaryForeground' : 'foreground'}
                        style={{ fontWeight: active ? '700' : '500', fontSize: 12 }}
                      >
                        {r}
                      </Text>
                    </PressableSurface>
                  );
                })}
              </View>
            </View>
          </View>
        ) : null}

        {eventType === 'WEIGHT' ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
              {t('cattle.bulk.event.weight')}
            </Text>
            <TextInput
              value={weightKg}
              onChangeText={setWeightKg}
              keyboardType="numeric"
              placeholder="e.g. 250"
              placeholderTextColor={colors.mutedForeground}
              testID="bulk-weight-input"
              style={{
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
                borderRadius: tokens.radius.sm,
                paddingHorizontal: tokens.spacing.sm,
                paddingVertical: tokens.spacing.xs + 2,
                color: colors.foreground,
                fontSize: 14,
                minHeight: 44,
              }}
            />
          </View>
        ) : null}

        {eventType === 'BCS' ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
              {t('events.bulk.bcsScore')}
            </Text>
            <TextInput
              value={bcsScore}
              onChangeText={setBcsScore}
              keyboardType="numeric"
              placeholder="3.0"
              placeholderTextColor={colors.mutedForeground}
              testID="bulk-bcs-input"
              style={{
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
                borderRadius: tokens.radius.sm,
                paddingHorizontal: tokens.spacing.sm,
                paddingVertical: tokens.spacing.xs + 2,
                color: colors.foreground,
                fontSize: 14,
                minHeight: 44,
              }}
            />
          </View>
        ) : null}

        {eventType === 'PREG_CHECK' ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
              {t('events.bulk.pregResult')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  { id: 'PREGNANT', label: t('events.bulk.pregPositive') },
                  { id: 'NOT_PREGNANT', label: t('events.bulk.pregNegative') },
                  { id: 'INCONCLUSIVE', label: t('events.bulk.pregInconclusive') },
                ] as const
              ).map((opt) => {
                const active = pregResult === opt.id;
                return (
                  <PressableSurface
                    key={opt.id}
                    accessibilityRole="button"
                    pressedStyle="overlay"
                    onPress={() => setPregResult(opt.id)}
                    testID={`bulk-preg-${opt.id}`}
                    style={{
                      flexGrow: 1,
                      paddingVertical: 8,
                      paddingHorizontal: 12,
                      borderRadius: tokens.radius.sm,
                      backgroundColor: active ? colors.primary : colors.card,
                      borderWidth: 1,
                      borderColor: active ? colors.primaryEdge : colors.border,
                      minHeight: 44,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      role="caption"
                      color={active ? 'primaryForeground' : 'foreground'}
                      style={{ fontWeight: active ? '700' : '500', textAlign: 'center' }}
                    >
                      {opt.label}
                    </Text>
                  </PressableSurface>
                );
              })}
            </View>
          </View>
        ) : null}

        {eventType === 'MOVE' && sheds.length > 0 ? (
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
              {t('events.bulk.shedLabel')}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
              {sheds.map((shed) => {
                const active = targetShedId === shed.id;
                return (
                  <PressableSurface
                    key={shed.id}
                    accessibilityRole="button"
                    pressedStyle="overlay"
                    onPress={() => setTargetShedId(active ? null : shed.id)}
                    style={{
                      paddingVertical: 6,
                      paddingHorizontal: tokens.spacing.sm,
                      borderRadius: tokens.radius.sm,
                      backgroundColor: active ? colors.successTint : colors.card,
                      borderWidth: 1,
                      borderColor: active ? colors.primaryEdge : colors.border,
                      minHeight: 36,
                      justifyContent: 'center',
                    }}
                  >
                    <Text role="caption" color={active ? 'primaryText' : 'foreground'}>
                      {shed.name}
                    </Text>
                  </PressableSurface>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Per-animal values toggle for WEIGHT, BCS, PREG_CHECK */}
        {supportsPerAnimal ? (
          <View
            style={{
              gap: tokens.spacing.sm,
              padding: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
            }}
          >
            <PressableSurface
              accessibilityRole="switch"
              accessibilityState={{ checked: usePerAnimal }}
              pressedStyle="overlay"
              onPress={() => setUsePerAnimal((v) => !v)}
              testID="bulk-per-animal-toggle"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                minHeight: 40,
              }}
            >
              <View style={{ flex: 1, paddingRight: tokens.spacing.sm }}>
                <Text role="label" weight="semibold" color="foreground">
                  {t('events.bulk.perAnimalToggle')}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {t('events.bulk.perAnimalHint')}
                </Text>
              </View>
              <View
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: tokens.radius.sm,
                  borderWidth: usePerAnimal ? 0 : 1.5,
                  borderColor: usePerAnimal ? colors.primary : colors.inputBorder,
                  backgroundColor: usePerAnimal ? colors.primary : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {usePerAnimal ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
              </View>
            </PressableSurface>

            {usePerAnimal ? (
              <View style={{ gap: tokens.spacing.xs }}>
                {selectedIds.map((id) => {
                  const cowLabel = animalLabelById.get(id) ?? id;
                  if (eventType === 'PREG_CHECK') {
                    const current = perAnimalPreg[id] ?? pregResult;
                    const pregOptions = [
                      { id: 'PREGNANT' as const, label: t('events.bulk.pregPositive') },
                      { id: 'NOT_PREGNANT' as const, label: t('events.bulk.pregOpen') },
                      { id: 'INCONCLUSIVE' as const, label: t('events.bulk.pregInconclusive') },
                    ];
                    return (
                      <View
                        key={id}
                        testID={`bulk-per-animal-row-${id}`}
                        style={{
                          gap: tokens.spacing.xs,
                          paddingVertical: 6,
                          minHeight: 48,
                        }}
                      >
                        <Text role="caption" weight="semibold" color="foreground">
                          {cowLabel}
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {pregOptions.map((opt) => (
                            <PressableSurface
                              key={opt.id}
                              accessibilityRole="button"
                              pressedStyle="overlay"
                              onPress={() => setPerAnimalPreg((prev) => ({ ...prev, [id]: opt.id }))}
                              testID={`bulk-per-animal-preg-${id}-${opt.id}`}
                              style={{
                                flexGrow: 1,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                                minHeight: 44,
                                borderRadius: tokens.radius.sm,
                                borderWidth: 1,
                                borderColor: current === opt.id ? colors.primaryEdge : colors.border,
                                backgroundColor: current === opt.id ? colors.primary : colors.card,
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              <Text
                                role="caption"
                                weight={current === opt.id ? 'semibold' : 'regular'}
                                color={current === opt.id ? 'primaryForeground' : 'foreground'}
                              >
                                {opt.label}
                              </Text>
                            </PressableSurface>
                          ))}
                        </View>
                      </View>
                    );
                  }

                  return (
                    <View
                      key={id}
                      testID={`bulk-per-animal-row-${id}`}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: tokens.spacing.sm,
                        minHeight: 48,
                      }}
                    >
                      <Text role="caption" weight="semibold" style={{ flex: 1 }}>
                        {cowLabel}
                      </Text>
                      <TextInput
                        value={perAnimalText[id] ?? ''}
                        onChangeText={(txt) =>
                          setPerAnimalText((prev) => ({ ...prev, [id]: txt }))
                        }
                        keyboardType="numeric"
                        placeholder={eventType === 'WEIGHT' ? weightKg || 'kg' : bcsScore || '3.0'}
                        placeholderTextColor={colors.mutedForeground}
                        testID={`bulk-per-animal-input-${id}`}
                        style={{
                          width: 96,
                          borderWidth: 1,
                          borderColor: colors.inputBorder,
                          borderRadius: tokens.radius.sm,
                          paddingHorizontal: tokens.spacing.sm,
                          paddingVertical: 6,
                          color: colors.foreground,
                          backgroundColor: colors.card,
                          fontSize: 13,
                          minHeight: 44,
                          textAlign: 'right',
                        }}
                      />
                    </View>
                  );
                })}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Mode: skipIneligible vs allOrNothing */}
        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
            {t('events.bulk.modeLabel')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <PressableSurface
              accessibilityRole="button"
              pressedStyle="overlay"
              onPress={() => setMode('skipIneligible')}
              testID="bulk-mode-skipIneligible"
              style={{
                flexGrow: 1,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: tokens.radius.sm,
                backgroundColor: mode === 'skipIneligible' ? colors.successTint : colors.card,
                borderWidth: 1,
                borderColor: mode === 'skipIneligible' ? colors.primaryEdge : colors.border,
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                role="caption"
                weight={mode === 'skipIneligible' ? 'semibold' : 'regular'}
                color={mode === 'skipIneligible' ? 'primaryText' : 'foreground'}
              >
                {t('events.bulk.modeSkip')}
              </Text>
            </PressableSurface>
            <PressableSurface
              accessibilityRole="button"
              pressedStyle="overlay"
              onPress={() => setMode('allOrNothing')}
              testID="bulk-mode-allOrNothing"
              style={{
                flexGrow: 1,
                paddingVertical: 8,
                paddingHorizontal: 12,
                borderRadius: tokens.radius.sm,
                backgroundColor: mode === 'allOrNothing' ? colors.successTint : colors.card,
                borderWidth: 1,
                borderColor: mode === 'allOrNothing' ? colors.primaryEdge : colors.border,
                minHeight: 44,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                role="caption"
                weight={mode === 'allOrNothing' ? 'semibold' : 'regular'}
                color={mode === 'allOrNothing' ? 'primaryText' : 'foreground'}
              >
                {t('events.bulk.modeAllOrNothing')}
              </Text>
            </PressableSurface>
          </View>
        </View>

        {/* 3. Notes */}
        <View style={{ gap: tokens.spacing.xs }}>
          <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
            {t('cattle.bulk.event.notes')}
          </Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Additional observations or notes"
            placeholderTextColor={colors.mutedForeground}
            multiline
            numberOfLines={2}
            style={{
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              borderRadius: tokens.radius.sm,
              paddingHorizontal: tokens.spacing.sm,
              paddingVertical: tokens.spacing.xs + 4,
              color: colors.foreground,
              fontSize: 14,
              minHeight: 56,
              textAlignVertical: 'top',
            }}
          />
        </View>

        {/* Dry-run preview result */}
        {previewResult ? (
          <View
            testID="bulk-preview-result"
            style={{
              padding: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: previewSkipped.length > 0 ? colors.warningEdge : colors.primaryEdge,
              backgroundColor: previewSkipped.length > 0 ? colors.warningTint : colors.successTint,
              gap: 4,
            }}
          >
            <Text role="label" weight="semibold" color="foreground">
              {t('events.bulk.previewSummary', {
                eligible: format.numberSafe(previewEligibleCount),
                skipped: format.numberSafe(previewResult.skipped ?? previewSkipped.length),
              })}
            </Text>
            {previewSkipped.map((row) => (
              <Text key={row.cattleId} role="caption" color="mutedForeground">
                {row.tagNumber}: {row.reason ?? 'BLOCKED'}
              </Text>
            ))}
          </View>
        ) : null}

        {/* 4. Action Buttons */}
        <View style={{ flexDirection: 'row', gap: tokens.spacing.xs, marginTop: tokens.spacing.xs }}>
          <View style={{ flex: 1 }}>
            <Button
              label={previewing ? t('events.bulk.previewing') : t('events.bulk.preview')}
              variant="secondary"
              size="md"
              fullWidth
              onPress={() => void handleDryRun()}
              disabled={submitting || previewing}
              testID="bulk-preview-btn"
            />
          </View>
          <View style={{ flex: 2 }}>
            <Button
              label={
                submitting
                  ? t('cattle.bulk.event.submitting')
                  : t('cattle.bulk.event.submit', { count: format.numberSafe(selectedIds.length) })
              }
              variant="primary"
              size="md"
              fullWidth
              onPress={() => void handleSubmit()}
              disabled={submitting || previewing}
              testID="bulk-event-submit-btn"
            />
          </View>
        </View>
      </ScrollView>
    </SheetModal>

    <DatePickerSheet
      visible={datePickerOpen}
      onClose={() => setDatePickerOpen(false)}
      mode="single"
      value={customDate}
      maxDate={farmDayKey(Date.now())}
      showTime={true}
      hour={eventHour}
      minute={eventMinute}
      onConfirmDateTime={(picked, h, m) => {
        if (picked) {
          setCustomDate(picked);
        }
        setEventHour(h);
        setEventMinute(m);
      }}
      testID="bulk-date-picker-sheet"
    />
    </>
  );
}
