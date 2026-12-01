/**
 * ReproEventDetailSheet: bottom sheet showing details for a tapped reproduction timeline
 * node (recorded REPRODUCTION event or derived projected milestone).
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../../components/actions/Button.tsx';
import { StatusBadge } from '../../components/display/StatusBadge.tsx';
import { SheetModal, SheetTitle } from '../../components/internal/SheetModal.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { useFormat, type Formatters } from '../../i18n/useFormat.ts';
import { useLocale, type TranslateFn } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing } from '../../theme/tokens.ts';
import {
  DEFAULT_VWP_DAYS,
  humanize,
  parseLocalDayMs,
  type PhaseKey,
  type ReproTimelineNode,
  type TimelineEventItem,
} from '../cattle-detail-model.ts';
import {
  CalendarClockIcon,
  CheckCircleIcon,
  EventKindIcon,
  HeartPulseIcon,
  SparklesIcon,
} from '../CattleIcons.tsx';

export interface ReproEventDetailSheetProps {
  node: ReproTimelineNode | null;
  onClose: () => void;
  onRecordEvent: (type?: string) => void;
  testID?: string;
}

const REPRO_EVENT_LABEL_KEYS: Record<string, MessageKey> = {
  HEAT: 'cattle.workspace.overview.reproTimeline.eventType.heat',
  BREEDING: 'cattle.workspace.overview.reproTimeline.eventType.breeding',
  SERVICE: 'cattle.workspace.overview.reproTimeline.eventType.service',
  PREG_CHECK: 'cattle.workspace.overview.reproTimeline.eventType.pregCheck',
  CALVING: 'cattle.workspace.overview.reproTimeline.eventType.calving',
  DRY_OFF: 'cattle.workspace.overview.reproTimeline.eventType.dryOff',
  ABORTION: 'cattle.workspace.overview.reproTimeline.eventType.abortion',
};

export function ReproEventIcon({ type, size = 16, color }: { type: string; size?: number; color: string }) {
  switch (type) {
    case 'HEAT':
      return <HeartPulseIcon size={size} color={color} />;
    case 'BREEDING':
    case 'SERVICE':
      return <SparklesIcon size={size} color={color} />;
    case 'PREG_CHECK':
      return <EventKindIcon kind="PREGNANCY_CHECK" size={size} color={color} />;
    case 'CALVING':
      return <EventKindIcon kind="CALVING" size={size} color={color} />;
    case 'DRY_OFF':
      return <EventKindIcon kind="DRY_OFF" size={size} color={color} />;
    default:
      return <CheckCircleIcon size={size} color={color} />;
  }
}

export function reproEventShortLabel(type: string, t: TranslateFn): string {
  const key = REPRO_EVENT_LABEL_KEYS[type];
  return key ? t(key) : humanize(type);
}

interface DetailField {
  key: string;
  label: string;
  value: string;
}

const ENUM_LABEL_KEYS: Record<string, MessageKey> = {
  // Detection & diagnosis methods
  VISUAL: 'cattle.workspace.overview.reproTimeline.enum.visual',
  SENSOR: 'cattle.workspace.overview.reproTimeline.enum.sensor',
  COLLAR: 'cattle.workspace.overview.reproTimeline.enum.collar',
  PEDOMETER: 'cattle.workspace.overview.reproTimeline.enum.pedometer',
  ACTIVITY_MONITOR: 'cattle.workspace.overview.reproTimeline.enum.activityMonitor',
  CHALK: 'cattle.workspace.overview.reproTimeline.enum.chalk',
  TAIL_PAINT: 'cattle.workspace.overview.reproTimeline.enum.tailPaint',
  OTHER: 'cattle.workspace.overview.reproTimeline.enum.other',
  PALPATION: 'cattle.workspace.overview.reproTimeline.enum.palpation',
  RECTAL_PALPATION: 'cattle.workspace.overview.reproTimeline.enum.rectalPalpation',
  ULTRASOUND: 'cattle.workspace.overview.reproTimeline.enum.ultrasound',
  BLOOD_TEST: 'cattle.workspace.overview.reproTimeline.enum.bloodTest',
  MILK_TEST: 'cattle.workspace.overview.reproTimeline.enum.milkTest',
  // Breeding methods
  AI: 'cattle.workspace.overview.reproTimeline.enum.ai',
  NATURAL: 'cattle.workspace.overview.reproTimeline.enum.natural',
  // Semen source & type
  FARM_INVENTORY: 'cattle.workspace.overview.reproTimeline.enum.farmInventory',
  TECHNICIAN_SUPPLIED: 'cattle.workspace.overview.reproTimeline.enum.technicianSupplied',
  OWN_BULL: 'cattle.workspace.overview.reproTimeline.enum.ownBull',
  EXTERNAL: 'cattle.workspace.overview.reproTimeline.enum.external',
  CONVENTIONAL: 'cattle.workspace.overview.reproTimeline.enum.conventional',
  SEXED: 'cattle.workspace.overview.reproTimeline.enum.sexed',
  // Service & PD status / results
  PENDING_CHECK: 'cattle.workspace.overview.reproTimeline.enum.pendingCheck',
  CONFIRMED_PREGNANT: 'cattle.workspace.overview.reproTimeline.enum.confirmedPregnant',
  PREGNANT: 'cattle.workspace.overview.reproTimeline.enum.pregnant',
  NOT_PREGNANT: 'cattle.workspace.overview.reproTimeline.enum.notPregnant',
  OPEN: 'cattle.workspace.overview.reproTimeline.enum.open',
  CANCELLED: 'cattle.workspace.overview.reproTimeline.enum.cancelled',
  INCONCLUSIVE: 'cattle.workspace.overview.reproTimeline.enum.inconclusive',
  // Payment methods
  CASH: 'cattle.workspace.overview.reproTimeline.enum.cash',
  MOBILE_BANKING: 'cattle.workspace.overview.reproTimeline.enum.mobileBanking',
  BANK_TRANSFER: 'cattle.workspace.overview.reproTimeline.enum.bankTransfer',
  CREDIT: 'cattle.workspace.overview.reproTimeline.enum.credit',
  FREE: 'cattle.workspace.overview.reproTimeline.enum.free',
  // Calving ease
  EASY: 'cattle.workspace.overview.reproTimeline.enum.easy',
  UNASSISTED: 'cattle.workspace.overview.reproTimeline.enum.unassisted',
  ASSISTED: 'cattle.workspace.overview.reproTimeline.enum.assisted',
  DIFFICULT: 'cattle.workspace.overview.reproTimeline.enum.difficult',
  DYSTOCIA: 'cattle.workspace.overview.reproTimeline.enum.dystocia',
  CAESAREAN: 'cattle.workspace.overview.reproTimeline.enum.caesarean',
  C_SECTION: 'cattle.workspace.overview.reproTimeline.enum.cSection',
  // Calf gender
  FEMALE: 'cattle.workspace.overview.reproTimeline.enum.female',
  MALE: 'cattle.workspace.overview.reproTimeline.enum.male',
  MIXED: 'cattle.workspace.overview.reproTimeline.enum.mixed',
  // Dry-off reasons
  END_OF_LACTATION: 'cattle.workspace.overview.reproTimeline.enum.endOfLactation',
  SCHEDULED: 'cattle.workspace.overview.reproTimeline.enum.scheduled',
  LOW_YIELD: 'cattle.workspace.overview.reproTimeline.enum.lowYield',
  HEALTH: 'cattle.workspace.overview.reproTimeline.enum.health',
  MASTITIS: 'cattle.workspace.overview.reproTimeline.enum.mastitis',
};

const HEAT_SIGN_KEYS: ReadonlyArray<readonly [string, MessageKey]> = [
  ['standingHeat', 'cattle.workspace.overview.reproTimeline.heatSign.standingHeat'],
  ['mucusDischarge', 'cattle.workspace.overview.reproTimeline.heatSign.mucusDischarge'],
  ['mountingBehavior', 'cattle.workspace.overview.reproTimeline.heatSign.mountingBehavior'],
  ['restlessness', 'cattle.workspace.overview.reproTimeline.heatSign.restlessness'],
];

function strVal(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function numVal(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function firstString(merged: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const s = strVal(merged[key]);
    if (s !== null) return s;
  }
  return null;
}

function firstNum(merged: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const n = numVal(merged[key]);
    if (n !== null) return n;
  }
  return null;
}

function translateEnum(val: unknown, t: TranslateFn): string | null {
  const s = strVal(val);
  if (s === null) return null;
  const norm = s.toUpperCase().replace(/[\s-]+/g, '_');
  const key = ENUM_LABEL_KEYS[norm];
  return key ? t(key) : humanize(s);
}

function formatIsoDay(val: unknown, format: Formatters): string | null {
  const s = strVal(val);
  if (s === null) return null;
  const ms = parseLocalDayMs(s.slice(0, 10));
  return Number.isFinite(ms) ? format.dateSafe(ms) : null;
}

function formatHeatSigns(merged: Record<string, unknown>, t: TranslateFn): string | null {
  const active: string[] = [];
  for (const [key, msgKey] of HEAT_SIGN_KEYS) {
    if (merged[key] === true || merged[key] === 'true') {
      active.push(t(msgKey));
    }
  }
  if (active.length > 0) return active.join(', ');

  for (const fallbackKey of ['signs', 'heatSigns', 'symptoms']) {
    const raw = merged[fallbackKey];
    if (Array.isArray(raw)) {
      const items = raw.map(strVal).filter((v): v is string => v !== null);
      if (items.length > 0) return items.join(', ');
    }
    const single = strVal(raw);
    if (single !== null) return single;
  }
  return null;
}

function extractEventFields(
  event: TimelineEventItem,
  t: TranslateFn,
  format: Formatters,
): DetailField[] {
  const merged: Record<string, unknown> = {
    ...(event.payload ?? {}),
    ...(event.data ?? {}),
    ...(event.detail ?? {}),
  };

  const fields: DetailField[] = [];
  const push = (key: string, labelKey: MessageKey, value: string | null) => {
    if (value !== null) {
      fields.push({ key, label: t(labelKey), value });
    }
  };

  switch (event.type) {
    case 'HEAT': {
      push('observedSigns', 'cattle.workspace.overview.reproTimeline.field.observedSigns', formatHeatSigns(merged, t));
      push(
        'detectionMethod',
        'cattle.workspace.overview.reproTimeline.field.detectionMethod',
        translateEnum(firstString(merged, ['detectionMethod', 'method']), t),
      );
      break;
    }

    case 'BREEDING':
    case 'SERVICE': {
      push(
        'breedingMethod',
        'cattle.workspace.overview.reproTimeline.field.method',
        translateEnum(firstString(merged, ['breedingMethod', 'method', 'serviceType']), t),
      );
      push(
        'sire',
        'cattle.workspace.overview.reproTimeline.field.sire',
        firstString(merged, ['sireNameOrCode', 'sireName', 'sire', 'bullName', 'sireTag', 'semenCode']),
      );
      push('semenSource', 'cattle.workspace.overview.reproTimeline.field.semenSource', translateEnum(merged.semenSource, t));
      push('semenType', 'cattle.workspace.overview.reproTimeline.field.semenType', translateEnum(merged.semenType, t));
      const breedingNo = numVal(merged.breedingNumber);
      push(
        'breedingNumber',
        'cattle.workspace.overview.reproTimeline.field.breedingNumber',
        breedingNo !== null ? format.numberSafe(breedingNo) : null,
      );
      push(
        'inseminator',
        'cattle.workspace.overview.reproTimeline.field.inseminator',
        firstString(merged, ['inseminator', 'technicianName', 'technician']),
      );
      push(
        'expectedPdCheck',
        'cattle.workspace.overview.reproTimeline.field.expectedPdCheck',
        formatIsoDay(merged.expectedPregnancyCheckDate, format),
      );
      push('status', 'cattle.workspace.overview.reproTimeline.field.status', translateEnum(merged.status, t));
      const cost = numVal(merged.serviceCost);
      const payment = translateEnum(merged.paymentMethod, t);
      if (cost !== null) {
        const formattedCost = format.moneySafe(cost);
        push(
          'serviceCost',
          'cattle.workspace.overview.reproTimeline.field.serviceCost',
          payment ? `${formattedCost} (${payment})` : formattedCost,
        );
      } else if (payment !== null) {
        push('paymentMethod', 'cattle.workspace.overview.reproTimeline.field.paymentMethod', payment);
      }
      break;
    }

    case 'PREG_CHECK': {
      push(
        'result',
        'cattle.workspace.overview.reproTimeline.field.result',
        translateEnum(firstString(merged, ['result', 'outcome', 'pregnancyStatus']), t),
      );
      push(
        'diagnosisMethod',
        'cattle.workspace.overview.reproTimeline.field.method',
        translateEnum(firstString(merged, ['diagnosisMethod', 'method']), t),
      );
      const gestDay = firstNum(merged, ['gestationDay', 'gestationDays', 'daysPregnant']);
      push(
        'gestationDay',
        'cattle.workspace.overview.reproTimeline.field.gestationDay',
        gestDay !== null
          ? t('cattle.workspace.overview.reproTimeline.value.days', { days: format.numberSafe(gestDay) })
          : null,
      );
      const months = numVal(merged.monthsPregnant);
      push(
        'monthsPregnant',
        'cattle.workspace.overview.reproTimeline.field.monthsPregnant',
        months !== null ? format.numberSafe(months) : null,
      );
      push(
        'expectedCalving',
        'cattle.workspace.overview.reproTimeline.field.expectedCalving',
        formatIsoDay(merged.expectedCalvingDate, format),
      );
      break;
    }

    case 'CALVING': {
      push(
        'calvingEase',
        'cattle.workspace.overview.reproTimeline.field.calvingEase',
        translateEnum(firstString(merged, ['calvingEase', 'ease']), t),
      );
      const calfCount = firstNum(merged, ['calfCount', 'calvesCount']);
      push(
        'calfCount',
        'cattle.workspace.overview.reproTimeline.field.calfCount',
        calfCount !== null ? format.numberSafe(calfCount) : null,
      );
      push(
        'calfGender',
        'cattle.workspace.overview.reproTimeline.field.calfGender',
        translateEnum(firstString(merged, ['calfGender', 'calfSex']), t),
      );
      push('calfTag', 'cattle.workspace.overview.reproTimeline.field.calfTag', strVal(merged.calfTagNumber));
      const birthWeight = numVal(merged.birthWeight);
      push(
        'birthWeight',
        'cattle.workspace.overview.reproTimeline.field.birthWeight',
        birthWeight !== null
          ? t('cattle.workspace.overview.reproTimeline.value.kg', { kg: format.numberSafe(birthWeight) })
          : null,
      );
      break;
    }

    case 'ABORTION': {
      const gestDay = firstNum(merged, ['gestationDay', 'gestationDays']);
      push(
        'gestationDay',
        'cattle.workspace.overview.reproTimeline.field.gestationDay',
        gestDay !== null
          ? t('cattle.workspace.overview.reproTimeline.value.days', { days: format.numberSafe(gestDay) })
          : null,
      );
      push(
        'suspectedCause',
        'cattle.workspace.overview.reproTimeline.field.suspectedCause',
        firstString(merged, ['suspectedCause', 'cause', 'reason']),
      );
      break;
    }

    case 'DRY_OFF': {
      push(
        'reason',
        'cattle.workspace.overview.reproTimeline.field.reason',
        translateEnum(firstString(merged, ['reason', 'dryOffReason', 'cause']), t),
      );
      break;
    }
  }

  return fields;
}

function milestoneBasisText(
  phaseKey: PhaseKey,
  gap: number | null,
  t: TranslateFn,
  formatNumber: (n: number) => string,
): string {
  switch (phaseKey) {
    case 'calved':
      return t('cattle.workspace.overview.reproTimeline.basis.calved');
    case 'vwp':
      return t('cattle.workspace.overview.reproTimeline.basis.vwp', {
        days: formatNumber(gap ?? DEFAULT_VWP_DAYS),
      });
    case 'bred':
      return t('cattle.workspace.overview.reproTimeline.basis.bred');
    case 'check':
      return t('cattle.workspace.overview.reproTimeline.basis.check', {
        days: formatNumber(gap ?? 35),
      });
    case 'due':
      return t('cattle.workspace.overview.reproTimeline.basis.due', {
        days: formatNumber(gap ?? 283),
      });
  }
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: spacing.md,
        paddingVertical: 6,
      }}
    >
      <Text role="caption" color="mutedForeground" style={{ flexShrink: 0 }}>
        {label}
      </Text>
      <Text role="body" color="popoverForeground" style={{ flex: 1, textAlign: 'right' }}>
        {value}
      </Text>
    </View>
  );
}

export function ReproEventDetailSheet({
  node,
  onClose,
  onRecordEvent,
  testID = 'repro-event-detail-sheet',
}: ReproEventDetailSheetProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const [cachedNode, setCachedNode] = useState<ReproTimelineNode | null>(node);

  useEffect(() => {
    if (node) setCachedNode(node);
  }, [node]);

  const activeNode = node ?? cachedNode;

  return (
    <SheetModal visible={node !== null} onRequestClose={onClose} testID={testID}>
      {activeNode?.kind === 'event' ? (
        <RecordedEventContent event={activeNode.event} date={activeNode.date} onClose={onClose} colors={colors} t={t} format={format} />
      ) : activeNode?.kind === 'milestone' ? (
        <MilestoneContent
          phaseKey={activeNode.phaseKey}
          date={activeNode.date}
          recorded={activeNode.marker.recorded}
          fromToday={activeNode.marker.fromToday}
          gap={activeNode.marker.gap}
          onClose={onClose}
          onRecordEvent={onRecordEvent}
          colors={colors}
          t={t}
          format={format}
        />
      ) : (
        <SheetTitle>{t('cattle.workspace.overview.reproTitle')}</SheetTitle>
      )}
    </SheetModal>
  );
}

function RecordedEventContent({
  event,
  date,
  onClose,
  colors,
  t,
  format,
}: {
  event: TimelineEventItem;
  date: string;
  onClose: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
  t: TranslateFn;
  format: ReturnType<typeof useFormat>;
}) {
  const title = event.title?.trim() ? event.title : reproEventShortLabel(event.type, t);
  const dateMs = Date.parse(event.eventAt || date);
  const dateTimeLabel = Number.isFinite(dateMs)
    ? format.dateTimeSafe(dateMs)
    : format.dateSafe(parseLocalDayMs(date));
  const fields = extractEventFields(event, t, format);
  const findingsItems = Array.isArray(event.findings)
    ? event.findings.filter((f) => f.trim() !== '')
    : event.findings && event.findings.trim() !== ''
      ? [event.findings]
      : [];

  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: radius.full,
            backgroundColor: colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ReproEventIcon type={event.type} size={18} color={colors.primaryForeground} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <SheetTitle>{title}</SheetTitle>
        </View>
        {event.provenance === 'HISTORICAL' ? (
          <StatusBadge
            tone="neutral"
            label={t('cattle.workspace.overview.reproTimeline.historicalBadge')}
            testID="repro-detail-historical-badge"
          />
        ) : null}
      </View>

      <View
        style={{
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.md,
          backgroundColor: colors.card,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
        }}
      >
        <DetailRow label={t('cattle.workspace.overview.reproTimeline.dateTimeLabel')} value={dateTimeLabel} />
        {fields.map((f) => (
          <DetailRow key={f.key} label={f.label} value={f.value} />
        ))}
        {event.recordedByName ? (
          <DetailRow label={t('cattle.workspace.overview.reproTimeline.recordedByLabel')} value={event.recordedByName} />
        ) : null}
      </View>

      {findingsItems.length > 0 ? (
        <View
          style={{
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radius.md,
            backgroundColor: colors.muted,
            padding: spacing.md,
            gap: 4,
          }}
        >
          <Text role="caption" weight="semibold" color="mutedForeground">
            {t('cattle.workspace.overview.reproTimeline.findingsLabel')}
          </Text>
          {findingsItems.map((item, idx) => (
            <Text key={idx} role="body" color="popoverForeground">
              {findingsItems.length > 1 ? `• ${item}` : item}
            </Text>
          ))}
        </View>
      ) : null}

      {event.notes ? (
        <View
          style={{
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: radius.md,
            backgroundColor: colors.muted,
            padding: spacing.md,
            gap: 4,
          }}
        >
          <Text role="caption" weight="semibold" color="mutedForeground">
            {t('cattle.workspace.overview.reproTimeline.notesLabel')}
          </Text>
          <Text role="body" color="popoverForeground">
            {event.notes}
          </Text>
        </View>
      ) : null}

      <Button
        variant="secondary"
        size="md"
        label={t('cattle.workspace.overview.reproTimeline.close')}
        onPress={onClose}
        testID="btn-close-repro-detail"
      />
    </View>
  );
}

function MilestoneContent({
  phaseKey,
  date,
  recorded,
  fromToday,
  gap,
  onClose,
  onRecordEvent,
  colors,
  t,
  format,
}: {
  phaseKey: PhaseKey;
  date: string;
  recorded: boolean;
  fromToday: number;
  gap: number | null;
  onClose: () => void;
  onRecordEvent: (type?: string) => void;
  colors: ReturnType<typeof useTheme>['colors'];
  t: TranslateFn;
  format: ReturnType<typeof useFormat>;
}) {
  const title = t(`cattle.workspace.overview.reproTimeline.milestoneTitle.${phaseKey}`);
  const formattedDate = format.dateSafe(parseLocalDayMs(date));
  const relativeText =
    fromToday === 0
      ? t('cattle.workspace.overview.reproTimeline.today')
      : fromToday > 0
        ? t('cattle.workspace.overview.reproTimeline.daysFromNow', { count: format.numberSafe(fromToday) })
        : t('cattle.workspace.overview.reproTimeline.daysAgo', { count: format.numberSafe(Math.abs(fromToday)) });
  const basisText = milestoneBasisText(phaseKey, gap, t, format.numberSafe);

  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: radius.full,
            backgroundColor: colors.card,
            borderWidth: 2,
            borderColor: colors.primary,
            borderStyle: recorded ? 'solid' : 'dashed',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <CalendarClockIcon size={18} color={colors.primary} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <SheetTitle>{title}</SheetTitle>
        </View>
        <StatusBadge
          tone={recorded ? 'success' : 'info'}
          label={t(
            recorded
              ? 'cattle.workspace.overview.reproTimeline.completedBadge'
              : 'cattle.workspace.overview.reproTimeline.projectedBadge',
          )}
          testID="repro-detail-milestone-badge"
        />
      </View>

      <View
        style={{
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radius.md,
          backgroundColor: colors.card,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.xs,
        }}
      >
        <DetailRow label={t('cattle.workspace.overview.reproTimeline.projectedDateLabel')} value={formattedDate} />
        <DetailRow label={t('cattle.workspace.overview.reproTimeline.relativeLabel')} value={relativeText} />
        <DetailRow label={t('cattle.workspace.overview.reproTimeline.basisLabel')} value={basisText} />
      </View>

      {phaseKey === 'check' && !recorded ? (
        <Button
          variant="primary"
          size="lg"
          label={t('cattle.workspace.overview.reproTimeline.recordPregCheck')}
          onPress={() => {
            onClose();
            onRecordEvent('PREG_CHECK');
          }}
          testID="btn-record-preg-check"
        />
      ) : null}

      <Button
        variant="secondary"
        size="md"
        label={t('cattle.workspace.overview.reproTimeline.close')}
        onPress={onClose}
        testID="btn-close-repro-detail"
      />
    </View>
  );
}
