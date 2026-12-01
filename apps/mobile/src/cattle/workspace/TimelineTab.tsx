/**
 * TimelineTab: Tab 2 of the Animal Workspace.
 * Full event history with category filter chips (All, Repro, Health, Growth, Moves, Notes),
 * "Show voided" toggle, date-grouped vertical timeline with per-segment dashed SVG connectors,
 * reduced-motion-aware entrance/press animations, and tap-to-inspect detail sheet.
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, Switch, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Card } from '../../components/display/Card.tsx';
import { StatusBadge } from '../../components/display/StatusBadge.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing } from '../../theme/tokens.ts';
import {
  addDaysIso,
  humanize,
  parseLocalDayMs,
  todayIso,
  type CattleDetail,
  type TimelineEventItem,
} from '../cattle-detail-model.ts';
import { EventKindIcon } from '../CattleIcons.tsx';
import { getTimelineGroupVisual, TimelineEventDetailSheet } from './TimelineEventDetailSheet.tsx';

export interface TimelineTabProps {
  detail: CattleDetail;
  testID?: string;
}

type FilterGroup = 'ALL' | 'REPRODUCTION' | 'HEALTH' | 'GROWTH' | 'MOVEMENT' | 'OTHER';

interface TimelineSection {
  dateKey: string;
  label: string;
  items: Array<{ event: TimelineEventItem; globalIndex: number }>;
}

function localDateKey(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isFinite(ms)) {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const prefix = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : 'unknown';
}

function TimelineSegmentConnector({ color, testID }: { color: string; testID: string }) {
  return (
    <View testID={testID} style={{ alignItems: 'center', justifyContent: 'center', marginVertical: 2 }}>
      <Svg width={20} height={26} viewBox="0 0 20 26" fill="none">
        <Path
          d="M 10 1 C 14 8, 6 18, 10 25"
          stroke={color}
          strokeWidth={2}
          strokeDasharray="4,4"
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

function AnimatedTimelineRow({
  index,
  filterKey,
  reduceMotion,
  children,
}: {
  index: number;
  filterKey: string;
  reduceMotion: boolean | null;
  children: (pressHandlers: { onPressIn: () => void; onPressOut: () => void }) => ReactNode;
}) {
  const entrance = useRef(new Animated.Value(1)).current;
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduceMotion !== false) {
      entrance.setValue(1);
      return;
    }
    entrance.setValue(0);
    const anim = Animated.timing(entrance, {
      toValue: 1,
      duration: 220,
      delay: Math.min(index * 35, 240),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [entrance, filterKey, index, reduceMotion]);

  const onPressIn = () => {
    if (reduceMotion !== false) return;
    Animated.timing(scale, {
      toValue: 0.985,
      duration: 90,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const onPressOut = () => {
    if (reduceMotion !== false) return;
    Animated.timing(scale, {
      toValue: 1,
      duration: 120,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View
      style={{
        opacity: entrance,
        transform: [
          {
            translateY: entrance.interpolate({
              inputRange: [0, 1],
              outputRange: [10, 0],
            }),
          },
          { scale },
        ],
      }}
    >
      {children({ onPressIn, onPressOut })}
    </Animated.View>
  );
}

export function TimelineTab({ detail, testID = 'tab-timeline' }: TimelineTabProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();

  const [activeGroup, setActiveGroup] = useState<FilterGroup>('ALL');
  const [showVoided, setShowVoided] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<TimelineEventItem | null>(null);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!cancelled) setReduceMotion(enabled);
      })
      .catch(() => {
        if (!cancelled) setReduceMotion(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filters: { key: FilterGroup; label: string }[] = [
    { key: 'ALL', label: t('cattle.workspace.timeline.filterAll') },
    { key: 'REPRODUCTION', label: t('cattle.workspace.timeline.filterRepro') },
    { key: 'HEALTH', label: t('cattle.workspace.timeline.filterHealth') },
    { key: 'GROWTH', label: t('cattle.workspace.timeline.filterGrowth') },
    { key: 'MOVEMENT', label: t('cattle.workspace.timeline.filterMoves') },
    { key: 'OTHER', label: t('cattle.workspace.timeline.filterNotes') },
  ];

  const filteredEvents = useMemo(() => {
    const list = detail.timelineEvents ?? [];
    return list.filter((ev) => {
      if (!showVoided && ev.status === 'VOIDED') return false;
      if (activeGroup === 'ALL') return true;
      return ev.group === activeGroup;
    });
  }, [detail.timelineEvents, activeGroup, showVoided]);

  const sections = useMemo<TimelineSection[]>(() => {
    const today = todayIso();
    const yesterday = addDaysIso(today, -1);
    const out: TimelineSection[] = [];

    const formatHeader = (dateKey: string): string => {
      if (dateKey === today) return t('cattle.workspace.timeline.today');
      if (dateKey === yesterday) return t('cattle.workspace.timeline.yesterday');
      const ms = parseLocalDayMs(dateKey);
      return Number.isFinite(ms) ? format.dateSafe(ms) : dateKey;
    };

    filteredEvents.forEach((event, globalIndex) => {
      const dateKey = localDateKey(event.eventAt);
      const last = out[out.length - 1];
      if (last && last.dateKey === dateKey) {
        last.items.push({ event, globalIndex });
      } else {
        out.push({
          dateKey,
          label: formatHeader(dateKey),
          items: [{ event, globalIndex }],
        });
      }
    });

    return out;
  }, [filteredEvents, format, t]);

  const filterKey = `${activeGroup}-${showVoided ? 'v' : 'a'}`;

  return (
    <View testID={testID} style={{ gap: 16, paddingHorizontal: 16, paddingVertical: 12 }}>
      {/* Filters row & Show voided switch */}
      <View style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {filters.map((f) => {
            const isSelected = activeGroup === f.key;
            return (
              <PressableSurface
                key={f.key}
                accessibilityRole="button"
                pressedStyle="overlay"
                testID={`filter-${f.key.toLowerCase()}`}
                onPress={() => setActiveGroup(f.key)}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 14,
                  borderRadius: radius.full,
                  backgroundColor: isSelected ? colors.primary : colors.card,
                  borderWidth: 1,
                  borderColor: isSelected ? colors.primary : colors.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  role="body"
                  style={{
                    fontWeight: isSelected ? '700' : '500',
                    color: isSelected ? colors.primaryForeground : colors.foreground,
                  }}
                >
                  {f.label}
                </Text>
              </PressableSurface>
            );
          })}
        </View>

        {/* Show voided toggle */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingVertical: 8,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
            paddingBottom: 12,
          }}
        >
          <Text role="body" style={{ color: colors.mutedForeground }}>
            {t('cattle.workspace.timeline.showVoided')}
          </Text>
          <Switch
            testID="switch-show-voided"
            value={showVoided}
            onValueChange={setShowVoided}
            trackColor={{ false: colors.muted, true: colors.primary }}
          />
        </View>
      </View>

      {/* Events List */}
      {filteredEvents.length === 0 ? (
        <Card>
          <View style={{ minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <EventKindIcon kind="NOTE" size={24} color={colors.mutedForeground} />
            <Text role="body" style={{ color: colors.mutedForeground }}>
              {t('cattle.workspace.timeline.empty')}
            </Text>
          </View>
        </Card>
      ) : (
        <View testID="timeline-vertical-list" style={{ gap: spacing.xs }}>
          {sections.map((section) => (
            <View key={section.dateKey} style={{ gap: spacing.xs }}>
              <View
                testID={`timeline-date-${section.dateKey}`}
                style={{
                  alignSelf: 'flex-start',
                  backgroundColor: colors.muted,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: radius.full,
                  paddingHorizontal: 12,
                  paddingVertical: 4,
                  marginTop: 4,
                  marginBottom: 4,
                }}
              >
                <Text role="caption" weight="semibold" color="mutedForeground">
                  {section.label}
                </Text>
              </View>

              {section.items.map(({ event, globalIndex }) => {
                const isVoided = event.status === 'VOIDED';
                const hasNext = globalIndex < filteredEvents.length - 1;
                const visual = getTimelineGroupVisual(event.group);
                const title = event.title?.trim() ? event.title : humanize(event.type);
                const eventMs = Date.parse(event.eventAt);
                const dateTimeText = Number.isFinite(eventMs) ? format.dateTimeSafe(eventMs) : event.eventAt;

                return (
                  <AnimatedTimelineRow
                    key={event.id || `event-${globalIndex}`}
                    index={globalIndex}
                    filterKey={filterKey}
                    reduceMotion={reduceMotion}
                  >
                    {({ onPressIn, onPressOut }) => (
                      <View style={{ flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm }}>
                        {/* Left rail: category-colored circular node + per-segment dashed SVG connector */}
                        <View style={{ width: 38, alignItems: 'center' }}>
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
                              opacity: isVoided ? 0.6 : 1,
                            }}
                          >
                            <EventKindIcon kind={event.type} size={17} color={colors[visual.icon]} />
                          </View>
                          {hasNext ? (
                            <TimelineSegmentConnector
                              color={colors.border}
                              testID={`timeline-connector-${globalIndex}`}
                            />
                          ) : null}
                        </View>

                        {/* Right card */}
                        <View style={{ flex: 1, minWidth: 0, paddingBottom: hasNext ? spacing.xs : 0 }}>
                          <PressableSurface
                            accessibilityRole="button"
                            accessibilityLabel={`${title}, ${dateTimeText}`}
                            pressedStyle="overlay"
                            testID={`timeline-event-${event.id || globalIndex}`}
                            onPress={() => setSelectedEvent(event)}
                            onPressIn={onPressIn}
                            onPressOut={onPressOut}
                            style={{
                              minHeight: 48,
                              backgroundColor: colors.card,
                              borderWidth: 1,
                              borderColor: colors.border,
                              borderRadius: radius.lg,
                              padding: spacing.md,
                            }}
                          >
                            <View style={{ gap: 6, opacity: isVoided ? 0.6 : 1 }}>
                              <View
                                style={{
                                  flexDirection: 'row',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: spacing.xs,
                                  flexWrap: 'wrap',
                                }}
                              >
                                <Text
                                  role="body"
                                  weight="semibold"
                                  color="cardForeground"
                                  style={{ flex: 1, minWidth: 120 }}
                                  numberOfLines={1}
                                >
                                  {title}
                                </Text>
                                {isVoided ? (
                                  <StatusBadge
                                    tone="destructive"
                                    label={t('cattle.workspace.timeline.voidedBadge')}
                                    testID={`timeline-voided-badge-${event.id || globalIndex}`}
                                  />
                                ) : null}
                              </View>

                              {event.notes ? (
                                <Text role="body" color="foreground" numberOfLines={2}>
                                  {event.notes}
                                </Text>
                              ) : null}

                              <View
                                style={{
                                  flexDirection: 'row',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  gap: spacing.xs,
                                  flexWrap: 'wrap',
                                }}
                              >
                                <Text role="caption" color="mutedForeground">
                                  {dateTimeText}
                                </Text>
                                {event.recordedByName ? (
                                  <View
                                    style={{
                                      paddingHorizontal: 8,
                                      paddingVertical: 2,
                                      borderRadius: radius.sm,
                                      backgroundColor: colors.muted,
                                    }}
                                  >
                                    <Text role="caption" color="mutedForeground">
                                      {event.recordedByName}
                                    </Text>
                                  </View>
                                ) : null}
                              </View>
                            </View>
                          </PressableSurface>
                        </View>
                      </View>
                    )}
                  </AnimatedTimelineRow>
                );
              })}
            </View>
          ))}
        </View>
      )}

      <TimelineEventDetailSheet
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
      />
    </View>
  );
}
