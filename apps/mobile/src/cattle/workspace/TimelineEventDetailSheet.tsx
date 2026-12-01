/**
 * TimelineEventDetailSheet: bottom sheet showing full details for a tapped timeline event.
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../../components/actions/Button.tsx';
import { StatusBadge, type StatusTone } from '../../components/display/StatusBadge.tsx';
import { SheetModal, SheetTitle } from '../../components/internal/SheetModal.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { useFormat, type Formatters } from '../../i18n/useFormat.ts';
import { useLocale, type TranslateFn } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing, type AnyColorName } from '../../theme/tokens.ts';
import { humanize, parseLocalDayMs, type TimelineEventItem } from '../cattle-detail-model.ts';
import { EventKindIcon } from '../CattleIcons.tsx';

export interface TimelineEventDetailSheetProps {
  event: TimelineEventItem | null;
  onClose: () => void;
  testID?: string;
}

export interface TimelineGroupVisual {
  bg: AnyColorName;
  border: AnyColorName;
  icon: AnyColorName;
  badgeTone: StatusTone;
  labelKey: MessageKey;
}

const GROUP_VISUALS: Readonly<Record<TimelineEventItem['group'], TimelineGroupVisual>> = {
  REPRODUCTION: {
    bg: 'accentPurpleTint',
    border: 'accentPurple',
    icon: 'accentPurple',
    badgeTone: 'info',
    labelKey: 'cattle.workspace.timeline.filterRepro',
  },
  HEALTH: {
    bg: 'destructiveTint',
    border: 'destructive',
    icon: 'destructive',
    badgeTone: 'destructive',
    labelKey: 'cattle.workspace.timeline.filterHealth',
  },
  GROWTH: {
    bg: 'infoTint',
    border: 'info',
    icon: 'info',
    badgeTone: 'info',
    labelKey: 'cattle.workspace.timeline.filterGrowth',
  },
  MOVEMENT: {
    bg: 'accentTealTint',
    border: 'accentTeal',
    icon: 'accentTeal',
    badgeTone: 'neutral',
    labelKey: 'cattle.workspace.timeline.filterMoves',
  },
  OTHER: {
    bg: 'muted',
    border: 'border',
    icon: 'mutedForeground',
    badgeTone: 'neutral',
    labelKey: 'cattle.workspace.timeline.filterNotes',
  },
};

export function getTimelineGroupVisual(group: TimelineEventItem['group']): TimelineGroupVisual {
  return GROUP_VISUALS[group] ?? GROUP_VISUALS.OTHER;
}

const ENUM_LABEL_KEYS: Record<string, MessageKey> = {
  VISUAL: 'cattle.workspace.overview.reproTimeline.enum.visual',
  SENSOR: 'cattle.workspace.overview.reproTimeline.enum.sensor',
  PALPATION: 'cattle.workspace.overview.reproTimeline.enum.palpation',
  RECTAL_PALPATION: 'cattle.workspace.overview.reproTimeline.enum.rectalPalpation',
  ULTRASOUND: 'cattle.workspace.overview.reproTimeline.enum.ultrasound',
  AI: 'cattle.workspace.overview.reproTimeline.enum.ai',
  NATURAL: 'cattle.workspace.overview.reproTimeline.enum.natural',
  FARM_INVENTORY: 'cattle.workspace.overview.reproTimeline.enum.farmInventory',
  TECHNICIAN_SUPPLIED: 'cattle.workspace.overview.reproTimeline.enum.technicianSupplied',
  CONVENTIONAL: 'cattle.workspace.overview.reproTimeline.enum.conventional',
  SEXED: 'cattle.workspace.overview.reproTimeline.enum.sexed',
  CONFIRMED_PREGNANT: 'cattle.workspace.overview.reproTimeline.enum.confirmedPregnant',
  PREGNANT: 'cattle.workspace.overview.reproTimeline.enum.pregnant',
  NOT_PREGNANT: 'cattle.workspace.overview.reproTimeline.enum.notPregnant',
  OPEN: 'cattle.workspace.overview.reproTimeline.enum.open',
  CASH: 'cattle.workspace.overview.reproTimeline.enum.cash',
  MOBILE_BANKING: 'cattle.workspace.overview.reproTimeline.enum.mobileBanking',
  BANK_TRANSFER: 'cattle.workspace.overview.reproTimeline.enum.bankTransfer',
  EASY: 'cattle.workspace.overview.reproTimeline.enum.easy',
  UNASSISTED: 'cattle.workspace.overview.reproTimeline.enum.unassisted',
  ASSISTED: 'cattle.workspace.overview.reproTimeline.enum.assisted',
  DIFFICULT: 'cattle.workspace.overview.reproTimeline.enum.difficult',
  FEMALE: 'cattle.workspace.overview.reproTimeline.enum.female',
  MALE: 'cattle.workspace.overview.reproTimeline.enum.male',
};

const SKIP_DETAIL_KEYS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'eventAt',
  'notes',
  'findings',
  'title',
  'type',
  'group',
  'status',
  'provenance',
]);

function isInternalIdKey(key: string): boolean {
  return key === 'id' || key.endsWith('Id') || key.endsWith('ID') || key.endsWith('_id');
}

function formatScalarValue(val: unknown, t: TranslateFn, format: Formatters): string | null {
  if (typeof val === 'boolean') {
    return t(val ? 'cattle.workspace.timeline.yes' : 'cattle.workspace.timeline.no');
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? format.numberSafe(val) : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
      const ms = Date.parse(trimmed);
      if (Number.isFinite(ms)) return format.dateTimeSafe(ms);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const ms = parseLocalDayMs(trimmed);
      if (Number.isFinite(ms)) return format.dateSafe(ms);
    }
    if (/^[A-Z0-9_]+$/.test(trimmed)) {
      const key = ENUM_LABEL_KEYS[trimmed];
      return key ? t(key) : humanize(trimmed);
    }
    return trimmed;
  }
  return null;
}

interface DetailField {
  key: string;
  label: string;
  value: string;
}

function extractTimelineDetailFields(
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
  for (const [key, raw] of Object.entries(merged)) {
    if (SKIP_DETAIL_KEYS.has(key) || isInternalIdKey(key)) continue;
    if (raw === null || raw === undefined) continue;

    let formatted: string | null = null;
    if (Array.isArray(raw)) {
      const items = raw
        .map((item) => formatScalarValue(item, t, format))
        .filter((v): v is string => v !== null);
      if (items.length > 0) formatted = items.join(', ');
    } else {
      formatted = formatScalarValue(raw, t, format);
    }

    if (formatted !== null) {
      fields.push({ key, label: humanize(key), value: formatted });
    }
  }
  return fields;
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

export function TimelineEventDetailSheet({
  event,
  onClose,
  testID = 'timeline-event-detail-sheet',
}: TimelineEventDetailSheetProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const [cachedEvent, setCachedEvent] = useState<TimelineEventItem | null>(event);

  useEffect(() => {
    if (event) setCachedEvent(event);
  }, [event]);

  const active = event ?? cachedEvent;

  return (
    <SheetModal visible={event !== null} onRequestClose={onClose} testID={testID}>
      {active ? (
        <TimelineEventDetailContent
          event={active}
          onClose={onClose}
          colors={colors}
          t={t}
          format={format}
        />
      ) : (
        <SheetTitle>{t('cattle.workspace.timeline.detailTitle')}</SheetTitle>
      )}
    </SheetModal>
  );
}

function TimelineEventDetailContent({
  event,
  onClose,
  colors,
  t,
  format,
}: {
  event: TimelineEventItem;
  onClose: () => void;
  colors: ReturnType<typeof useTheme>['colors'];
  t: TranslateFn;
  format: Formatters;
}) {
  const visual = getTimelineGroupVisual(event.group);
  const isVoided = event.status === 'VOIDED';
  const title = event.title?.trim() ? event.title : humanize(event.type);
  const dateMs = Date.parse(event.eventAt);
  const dateTimeLabel = Number.isFinite(dateMs) ? format.dateTimeSafe(dateMs) : event.eventAt;
  const fields = extractTimelineDetailFields(event, t, format);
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
            backgroundColor: colors[visual.bg],
            borderWidth: 1.5,
            borderColor: colors[visual.border],
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <EventKindIcon kind={event.type} size={18} color={colors[visual.icon]} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <SheetTitle>{title}</SheetTitle>
        </View>
        {isVoided ? (
          <StatusBadge
            tone="destructive"
            label={t('cattle.workspace.timeline.voidedBadge')}
            testID="timeline-detail-voided-badge"
          />
        ) : (
          <StatusBadge
            tone={visual.badgeTone}
            label={t(visual.labelKey)}
            testID="timeline-detail-group-badge"
          />
        )}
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
        {event.recordedByName ? (
          <DetailRow label={t('cattle.workspace.overview.reproTimeline.recordedByLabel')} value={event.recordedByName} />
        ) : null}
        {fields.map((f) => (
          <DetailRow key={f.key} label={f.label} value={f.value} />
        ))}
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
        testID="btn-close-timeline-detail"
      />
    </View>
  );
}
