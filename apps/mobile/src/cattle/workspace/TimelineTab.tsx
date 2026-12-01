/**
 * TimelineTab: Tab 2 of the Animal Workspace.
 * Full event history with horizontal category filter strip, 48dp "Show voided" row,
 * editorial date headers, gap-free dynamic-height dashed SVG rail connectors,
 * reduced-motion-aware entrance/press animations, and tap-to-inspect detail sheet.
 * Strictly zero drop shadows (ADR-007 compliant).
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, ScrollView, Switch, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Card } from '../../components/display/Card.tsx';
import { StatusBadge } from '../../components/display/StatusBadge.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { useReduceMotion } from '../../components/internal/useReduceMotion.ts';
import { Text } from '../../components/primitives/Text.tsx';
import { SAFE_PLACEHOLDER } from '../../i18n/formatters.ts';
import { useFormat, type Formatters } from '../../i18n/useFormat.ts';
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
import { ChevronRightIcon, EventKindIcon } from '../CattleIcons.tsx';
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

const PREVIEW_METRIC_KEYS = [
  'weightKg',
  'method',
  'sireName',
  'temperature',
  'vaccine',
  'shedName',
] as const;

function localDateKey(iso: string, farmDay: (input: Date | number) => string): string {
  const ms = Date.parse(iso);
  if (Number.isFinite(ms)) {
    return farmDay(ms);
  }
  const prefix = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : '';
}

function extractPreviewMetrics(event: TimelineEventItem, format: Formatters): string[] {
  const merged: Record<string, unknown> = {
    ...(event.payload ?? {}),
    ...(event.data ?? {}),
    ...(event.detail ?? {}),
  };

  const pills: string[] = [];
  for (const key of PREVIEW_METRIC_KEYS) {
    if (pills.length >= 2) break;
    const raw = merged[key];
    if (raw === null || raw === undefined) continue;

    if (typeof raw === 'number' && Number.isFinite(raw)) {
      if (key === 'weightKg') {
        pills.push(`${format.numberSafe(raw)} kg`);
      } else if (key === 'temperature') {
        pills.push(`${format.numberSafe(raw)}°`);
      } else {
        pills.push(format.numberSafe(raw));
      }
    } else if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      pills.push(/^[A-Z0-9_]+$/.test(trimmed) && trimmed.includes('_') ? humanize(trimmed) : trimmed);
    }
  }
  return pills;
}

function TimelineSegmentConnector({ color, testID }: { color: string; testID: string }) {
  const [height, setHeight] = useState(24);

  return (
    <View
      testID={testID}
      onLayout={(e) => {
        const measured = Math.round(e.nativeEvent.layout.height);
        if (measured > 0 && measured !== height) {
          setHeight(measured);
        }
      }}
      style={{ flex: 1, width: 16, alignItems: 'center' }}
    >
      <Svg width={16} height={height} viewBox={`0 0 16 ${height}`} fill="none">
        <Path
          d={`M 8 1 L 8 ${Math.max(1, height - 1)}`}
          stroke={color}
          strokeWidth={1.5}
          strokeDasharray="3,5"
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
  reduceMotion: boolean;
  children: (pressHandlers: { onPressIn: () => void; onPressOut: () => void }) => ReactNode;
}) {
  const entrance = useRef(new Animated.Value(reduceMotion ? 1 : 0)).current;
  const scale = useRef(new Animated.Value(1)).current;
  const prevFilterKey = useRef(filterKey);

  useEffect(() => {
    if (reduceMotion) {
      entrance.setValue(1);
      return;
    }

    if (prevFilterKey.current !== filterKey) {
      prevFilterKey.current = filterKey;
      entrance.setValue(0);
    }

    const anim = Animated.timing(entrance, {
      toValue: 1,
      duration: 200,
      delay: Math.min(index * 30, 180),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [entrance, filterKey, index, reduceMotion]);

  const onPressIn = () => {
    if (reduceMotion) return;
    Animated.timing(scale, {
      toValue: 0.985,
      duration: 90,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  };

  const onPressOut = () => {
    if (reduceMotion) return;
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
              outputRange: [8, 0],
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
  const reduceMotion = useReduceMotion();

  const [activeGroup, setActiveGroup] = useState<FilterGroup>('ALL');
  const [showVoided, setShowVoided] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<TimelineEventItem | null>(null);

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
      if (!dateKey) return SAFE_PLACEHOLDER;
      if (dateKey === today) return t('cattle.workspace.timeline.today');
      if (dateKey === yesterday) return t('cattle.workspace.timeline.yesterday');
      const ms = parseLocalDayMs(dateKey);
      return Number.isFinite(ms) ? format.dateSafe(ms) : SAFE_PLACEHOLDER;
    };

    filteredEvents.forEach((event, globalIndex) => {
      const dateKey = localDateKey(event.eventAt, format.farmDay);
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
    <View testID={testID} style={{ gap: 14, paddingHorizontal: 16, paddingVertical: 12 }}>
      {/* Horizontal Filter Strip & 48dp Show Voided Row */}
      <View style={{ gap: 8 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          {filters.map((f) => {
            const isSelected = activeGroup === f.key;
            return (
              <PressableSurface
                key={f.key}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                pressedStyle="overlay"
                hitSlop={4}
                testID={`filter-${f.key.toLowerCase()}`}
                onPress={() => setActiveGroup(f.key)}
                style={{
                  minHeight: 40,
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
                  role="caption"
                  style={{
                    fontWeight: isSelected ? '700' : '600',
                    color: isSelected ? colors.primaryForeground : colors.foreground,
                  }}
                >
                  {f.label}
                </Text>
              </PressableSurface>
            );
          })}
        </ScrollView>

        <PressableSurface
          accessibilityRole="switch"
          accessibilityState={{ checked: showVoided }}
          pressedStyle="overlay"
          onPress={() => setShowVoided((prev) => !prev)}
          style={{
            minHeight: 48,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingVertical: 8,
            paddingHorizontal: 2,
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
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
        </PressableSurface>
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
        <View testID="timeline-vertical-list" style={{ gap: spacing.sm }}>
          {sections.map((section, sectionIdx) => (
            <View key={`${section.dateKey || 'invalid'}-${sectionIdx}`} style={{ gap: spacing.xs }}>
              {/* Editorial Date Header */}
              <View
                testID={`timeline-date-${section.dateKey || sectionIdx}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: sectionIdx === 0 ? 0 : 6,
                  marginBottom: 4,
                }}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: radius.full,
                    backgroundColor: colors.primary,
                  }}
                />
                <Text role="caption" weight="semibold" color="foreground">
                  {section.label}
                </Text>
                <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
                <View
                  style={{
                    backgroundColor: colors.muted,
                    borderWidth: 1,
                    borderColor: colors.border,
                    borderRadius: radius.full,
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                  }}
                >
                  <Text role="caption" weight="semibold" color="mutedForeground">
                    {format.numberSafe(section.items.length)}
                  </Text>
                </View>
              </View>

              {section.items.map(({ event, globalIndex }) => {
                const isVoided = event.status === 'VOIDED';
                const hasNext = globalIndex < filteredEvents.length - 1;
                const visual = getTimelineGroupVisual(event.group);
                const title = event.title?.trim() ? event.title : humanize(event.type);
                const eventMs = Date.parse(event.eventAt);
                const timeText = Number.isFinite(eventMs) ? format.timeSafe(eventMs) : SAFE_PLACEHOLDER;
                const previewMetrics = extractPreviewMetrics(event, format);

                return (
                  <AnimatedTimelineRow
                    key={event.id || `event-${globalIndex}`}
                    index={globalIndex}
                    filterKey={filterKey}
                    reduceMotion={reduceMotion}
                  >
                    {({ onPressIn, onPressOut }) => (
                      <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                        {/* Left rail: 36x36 category-colored node + dynamic-height dashed SVG connector */}
                        <View style={{ width: 40, alignItems: 'center' }}>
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

                        {/* Subtle horizontal tick anchoring card to its node */}
                        <View
                          style={{
                            width: 8,
                            height: 1.5,
                            backgroundColor: colors.border,
                            marginTop: 17,
                            opacity: isVoided ? 0.5 : 0.85,
                          }}
                        />

                        {/* Right card */}
                        <View style={{ flex: 1, minWidth: 0, paddingBottom: hasNext ? spacing.sm : 0 }}>
                          <PressableSurface
                            accessibilityRole="button"
                            accessibilityLabel={`${title}, ${timeText}`}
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
                              {/* Top meta row: category label + time only + chevron */}
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: spacing.xs,
                                }}
                              >
                                <Text
                                  role="caption"
                                  weight="semibold"
                                  style={{ color: colors[visual.icon] }}
                                  numberOfLines={1}
                                >
                                  {t(visual.labelKey)}
                                </Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                  <Text role="caption" color="mutedForeground">
                                    {timeText}
                                  </Text>
                                  <ChevronRightIcon size={14} color={colors.mutedForeground} />
                                </View>
                              </View>

                              {/* Title row */}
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
                                  color="cardForeground"
                                  style={{ flex: 1, minWidth: 120, fontSize: 15, fontWeight: '700' }}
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

                              {/* Rich preview: up to 2 compact metric pills */}
                              {previewMetrics.length > 0 ? (
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                  {previewMetrics.map((metric, idx) => (
                                    <View
                                      key={`${metric}-${idx}`}
                                      style={{
                                        backgroundColor: colors.muted,
                                        borderRadius: radius.sm,
                                        paddingHorizontal: 8,
                                        paddingVertical: 3,
                                      }}
                                    >
                                      <Text role="caption" color="mutedForeground" numberOfLines={1}>
                                        {metric}
                                      </Text>
                                    </View>
                                  ))}
                                </View>
                              ) : null}

                              {/* Notes preview */}
                              {event.notes ? (
                                <Text role="body" color="mutedForeground" numberOfLines={2}>
                                  {event.notes}
                                </Text>
                              ) : null}

                              {/* Footer: author attribution only if recordedByName exists */}
                              {event.recordedByName ? (
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    paddingTop: 2,
                                  }}
                                >
                                  <Text role="caption" color="mutedForeground" numberOfLines={1}>
                                    {event.recordedByName}
                                  </Text>
                                </View>
                              ) : null}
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
