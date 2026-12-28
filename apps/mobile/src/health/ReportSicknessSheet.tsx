/**
 * Report sickness (T4): the one mobile sickness form, opened from the Healthcare page, the animal screen and Events.
 * Fields are `CreateHealthCaseDto`'s; the write is queued in the outbox (`health.createCase`), so it works offline
 * and the outbox key stops a retry creating two cases. It is recorded as an ILLNESS animal event, so it shows on the
 * timeline. The event API only WARNS about an open case for the same condition (it saves a second one), so the block
 * below is the only guard: it needs a connection, and two phones reporting offline create two (the sheet says so).
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { farmDayKey } from '@rakhal/domain';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader } from '../purchasing/PurchasingSheetFrame.tsx';
import {
  CARE_TYPES,
  CARE_TYPE_KEYS,
  CONDITIONS,
  CONDITION_KEYS,
  FEVER_ABOVE,
  PRIORITIES,
  PRIORITY_HINT_KEYS,
  PRIORITY_KEYS,
  SYMPTOMS,
  buildReportWrite,
  cowName,
  dayOfIllness,
  emptyReportForm,
  findBlockingCase,
  parseSickBayPage,
  readTemperature,
  seenAtFrom,
  validateReport,
  type Cow,
  type ReportForm,
  type SickCase,
} from './health-model.ts';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';

export interface ReportSicknessSheetProps {
  visible: boolean;
  /** Preselected animal (from the animal screen or Events). */
  cow?: Cow | null;
  onClose: () => void;
  /** The report is saved on the phone; `message` is what to tell the worker. */
  onQueued: (message: string) => void;
}

export function ReportSicknessSheet({ visible, cow = null, onClose, onQueued }: ReportSicknessSheetProps) {
  const { client, permissions } = useAuth();
  const sync = useSync();
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();

  const [form, setForm] = useState<ReportForm>(() => emptyReportForm(cow));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [openCases, setOpenCases] = useState<SickCase[]>([]);
  // Synchronous guard: two taps in one frame must queue one report.
  const saving = useRef(false);

  // A fresh form each time the sheet opens (or for another animal).
  const cowId = cow?.id ?? null;
  const cowRef = useRef(cow);
  cowRef.current = cow;
  useEffect(() => {
    if (!visible) return;
    setForm(emptyReportForm(cowRef.current));
    setTried(false);
    setFailed(false);
    setBusy(false);
    saving.current = false;
  }, [visible, cowId]);

  const pickedId = form.cow?.id ?? null;
  const canRead = can(permissions, 'healthcare.read');
  useEffect(() => {
    setOpenCases([]);
    if (!visible || !pickedId || !canRead) return;
    let active = true;
    client
      .get<unknown>('/health/sick-bay', { query: { cattleId: pickedId, limit: 20 } })
      .then((res) => {
        if (active) setOpenCases(parseSickBayPage(res.data, res.meta).items.filter((c) => c.cow.id === pickedId));
      })
      .catch(() => undefined); // offline: not checked, a duplicate is saved with a warning on the event
    return () => {
      active = false;
    };
  }, [visible, pickedId, canRead, client]);

  const set = (patch: Partial<ReportForm>) => setForm((prev) => ({ ...prev, ...patch }));
  const errors = validateReport(form);
  const temperature = readTemperature(form.temperature);
  const blocking = findBlockingCase(openCases, form.condition);
  const shownCase = blocking ?? openCases[0];
  const picker = new Date(form.seenAt ?? Date.now());
  const seenText = form.seenAt === null ? t('health.report.seenNow') : format.dateTimeSafe(form.seenAt);

  const save = async () => {
    if (saving.current) return;
    setTried(true);
    if (Object.keys(errors).length > 0 || blocking) return;
    saving.current = true;
    setBusy(true);
    setFailed(false);
    const offline = sync.snapshot.state === 'offline';
    try {
      await sync.enqueue({
        endpoint: 'health.createCase',
        method: 'POST',
        ...buildReportWrite(form, Date.now()),
      });
      // `saving` stays set: this sheet is finished until it opens again.
      onQueued(t(offline ? 'health.report.savedOffline' : 'health.report.saved'));
    } catch {
      saving.current = false;
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const toggleSymptom = (value: string) =>
    setForm((prev) => ({
      ...prev,
      symptoms: prev.symptoms.includes(value) ? prev.symptoms.filter((s) => s !== value) : [...prev.symptoms, value],
    }));

  const fieldError = (key: keyof typeof errors) => {
    const message = errors[key];
    return tried && message ? (
      <Text role="caption" color="destructiveText" testID={`health-report-error-${key}`} accessibilityLiveRegion="polite">
        {t(message)}
      </Text>
    ) : null;
  };

  return (
    <>
      <HealthSheetFrame
        visible={visible}
        title={t('health.report.title')}
        onClose={onClose}
        busy={busy}
        error={failed ? t('health.report.failed') : null}
        actions={[
          {
            label: t('health.report.save'),
            onPress: () => void save(),
            loading: busy,
            disabled: blocking !== undefined,
            testID: 'health-report-save',
          },
        ]}
        testID="health-report"
      >
        <Text role="caption" color="mutedForeground">
          {t('health.report.requiredLegend')}
        </Text>

        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.field.animal')} required />
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={
              form.cow ? t('health.report.animalChosen', { name: cowName(form.cow) }) : t('health.report.chooseAnimal')
            }
            pressedStyle="overlay"
            onPress={() => setPickerOpen(true)}
            testID="health-report-animal"
            style={{
              minHeight: tokens.touchTarget.min,
              flexDirection: 'row',
              alignItems: 'center',
              gap: tokens.spacing.sm,
              paddingHorizontal: tokens.spacing.md,
              paddingVertical: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: tried && errors.cow ? colors.destructive : colors.inputBorder,
            }}
          >
            <Text role="body" color={form.cow ? 'foreground' : 'mutedForeground'} style={{ flex: 1 }}>
              {form.cow ? [form.cow.tagNumber, form.cow.name].filter(Boolean).join(' · ') : t('health.report.chooseAnimal')}
            </Text>
            <Glyph name="chevronRight" size={16} color="mutedForeground" />
          </PressableSurface>
          {fieldError('cow')}
          {shownCase && form.cow ? (
            <View testID="health-report-open-case">
              <StatusBadge
                tone={blocking ? 'destructive' : 'warning'}
                label={t(blocking ? 'health.report.openCaseSame' : 'health.report.openCaseOther', {
                  name: cowName(form.cow),
                  condition: shownCase.condition ? t(CONDITION_KEYS[shownCase.condition]) : (shownCase.note ?? '—'),
                  day: format.numberSafe(dayOfIllness(shownCase.startDate, Date.now())),
                })}
              />
            </View>
          ) : null}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('cattle.eventForm.dateTime')} required />
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={`${t('cattle.eventForm.dateTime')}: ${seenText}`}
            pressedStyle="overlay"
            onPress={() => setDateOpen(true)}
            testID="health-report-when"
            style={{
              minHeight: tokens.touchTarget.min,
              flexDirection: 'row',
              alignItems: 'center',
              gap: tokens.spacing.sm,
              paddingHorizontal: tokens.spacing.md,
              paddingVertical: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: errors.seenAt ? colors.destructive : colors.inputBorder,
            }}
          >
            <Text role="body" style={{ flex: 1 }}>
              {seenText}
            </Text>
            <Glyph name="chevronRight" size={16} color="mutedForeground" />
          </PressableSurface>
          {errors.seenAt ? (
            <Text role="caption" color="destructiveText" testID="health-report-error-seenAt" accessibilityLiveRegion="polite">
              {t(errors.seenAt)}
            </Text>
          ) : null}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.field.condition')} required />
          <ChipGroup accessibilityLabel={t('health.field.condition')}>
            {CONDITIONS.map((value) => (
              <Chip
                key={value}
                label={t(CONDITION_KEYS[value])}
                selected={form.condition === value}
                onPress={() => set({ condition: value })}
                testID={`health-report-condition-${value}`}
              />
            ))}
          </ChipGroup>
          {fieldError('condition')}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.field.priority')} required />
          <ChipGroup accessibilityLabel={t('health.field.priority')}>
            {PRIORITIES.map((value) => (
              <Chip
                key={value}
                label={t(PRIORITY_KEYS[value])}
                selected={form.priority === value}
                onPress={() => set({ priority: value })}
                testID={`health-report-priority-${value}`}
              />
            ))}
          </ChipGroup>
          <Text role="caption" color="mutedForeground">
            {t(PRIORITY_HINT_KEYS[form.priority])}
          </Text>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.field.careType')} required />
          <ChipGroup accessibilityLabel={t('health.field.careType')}>
            {CARE_TYPES.map((value) => (
              <Chip
                key={value}
                label={t(CARE_TYPE_KEYS[value])}
                selected={form.careType === value}
                onPress={() => set({ careType: value })}
                testID={`health-report-care-${value}`}
              />
            ))}
          </ChipGroup>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <FieldHeader label={t('health.field.symptoms')} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
            {SYMPTOMS.map(({ value, labelKey }) => {
              const on = form.symptoms.includes(value);
              return (
                <PressableSurface
                  key={value}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t(labelKey)}
                  pressedStyle="overlay"
                  onPress={() => toggleSymptom(value)}
                  testID={`health-report-symptom-${value}`}
                  style={{
                    minHeight: tokens.touchTarget.min,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: tokens.spacing.xs,
                    paddingHorizontal: tokens.spacing.md,
                    paddingVertical: tokens.spacing.sm,
                    borderRadius: tokens.radius.md,
                    borderWidth: 1,
                    borderColor: on ? colors.primary : colors.inputBorder,
                    backgroundColor: on ? colors.successTint : colors.popover,
                  }}
                >
                  {on ? <Glyph name="check" size={16} color="primaryText" /> : null}
                  <Text role="label">{t(labelKey)}</Text>
                </PressableSurface>
              );
            })}
          </View>
          <TextField
            label={t('health.field.otherSymptoms')}
            value={form.otherSymptoms}
            onChangeText={(otherSymptoms) => set({ otherSymptoms })}
            optional
            testID="health-report-other-symptoms"
          />
        </View>

        <TextField
          label={t('health.field.temperature')}
          unit="°C"
          value={form.temperature}
          onChangeText={(value) => set({ temperature: value })}
          keyboardType="decimal-pad"
          optional
          error={temperature.state === 'invalid' ? t('health.report.error.temperature') : undefined}
          hint={temperature.state === 'ok' && temperature.value > FEVER_ABOVE ? t('health.report.feverHint') : undefined}
          testID="health-report-temperature"
        />

        <TextField
          label={t('health.field.note')}
          value={form.note}
          onChangeText={(note) => set({ note })}
          multiline
          maxLength={2000}
          optional
          testID="health-report-note"
        />

        <Text role="caption" color="mutedForeground" testID="health-report-duplicate-help">
          {t('health.report.duplicateHelp')}
        </Text>
      </HealthSheetFrame>

      <DatePickerSheet
        visible={visible && dateOpen}
        onClose={() => setDateOpen(false)}
        mode="single"
        value={farmDayKey(picker.getTime())}
        maxDate={farmDayKey(Date.now())}
        showTime
        hour={picker.getHours()}
        minute={picker.getMinutes()}
        onConfirmDateTime={(day, hour, minute) => set({ seenAt: seenAtFrom(day ?? farmDayKey(picker.getTime()), hour, minute) })}
        testID="health-report-date-sheet"
      />

      {/* Beside the form sheet, not inside its scroller (LESSONS 2026-12-23). */}
      {pickerOpen ? (
        <AnimalPickerModal
          visible
          mode="single"
          eventType="ILLNESS"
          title={t('health.report.chooseAnimal')}
          onClose={() => setPickerOpen(false)}
          onConfirm={([picked]) => {
            if (picked) set({ cow: { id: picked.id, tagNumber: picked.tagNumber, name: picked.name } });
            setPickerOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
