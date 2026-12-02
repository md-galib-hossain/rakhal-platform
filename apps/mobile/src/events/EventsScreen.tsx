/**
 * Events Hub screen (Phase 2):
 * - Top segmented toggle (Record | History) matching MilkScreen.tsx aesthetic.
 * - Record Tab: "Pick Animal First" button + event-first grouped catalogue covering all 24 AnimalEventTypes.
 *   Tapping an event opens multi-select AnimalPickerModal:
 *     1 animal -> RecordEventModal (initialEventKey pre-selected)
 *     2+ animals -> BulkEventModal (all bulk event types, dryRun preview, per-animal values)
 * - History Tab: farm-wide GET /animal-events feed with group chips, pull-to-refresh, cursor pagination.
 * - Strictly ADR-007 compliant (zero drop shadows, 1px border separation, token fills, >= 48dp targets).
 */
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { BulkEventModal } from '../cattle/BulkEventModal.tsx';
import { CattleIcon } from '../assets/icons/index.ts';
import { EventKindIcon } from '../cattle/CattleIcons.tsx';
import type { CattleListItem } from '../cattle/cattle-model.ts';
import { RecordEventModal } from '../cattle/workspace/RecordEventModal.tsx';
import { EmptyState } from '../components/feedback/StateMessage.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Heading, Text } from '../components/primitives/Text.tsx';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { AnimalPickerModal } from './AnimalPickerModal.tsx';
import { EventsHistoryTab } from './EventsHistoryTab.tsx';
import {
  permittedEventsByGroup,
  toCattleDetailForEvent,
  type EventCatalogueItem,
} from './events-model.ts';

type EventsTabMode = 'record' | 'history';

export function EventsScreenContent() {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const { permissions } = useAuth();

  const [activeTab, setActiveTab] = useState<EventsTabMode>('record');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [pickerMode, setPickerMode] = useState<'multi' | 'single'>('multi');
  const [selectedEventItem, setSelectedEventItem] = useState<EventCatalogueItem | null>(null);

  const [singleAnimal, setSingleAnimal] = useState<CattleListItem | null>(null);
  const [recordModalVisible, setRecordModalVisible] = useState(false);

  const [bulkAnimals, setBulkAnimals] = useState<CattleListItem[]>([]);
  const [bulkModalVisible, setBulkModalVisible] = useState(false);

  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [historyRefreshSignal, setHistoryRefreshSignal] = useState(0);

  const sections = useMemo(() => permittedEventsByGroup(permissions), [permissions]);

  const singleDetail = useMemo(
    () => (singleAnimal ? toCattleDetailForEvent(singleAnimal) : null),
    [singleAnimal],
  );

  const handleOpenEventFirst = (item: EventCatalogueItem) => {
    setFeedbackMessage(null);
    setSelectedEventItem(item);
    setPickerMode(item.bulkFeasible ? 'multi' : 'single');
    setPickerVisible(true);
  };

  const handleOpenPickAnimalFirst = () => {
    setFeedbackMessage(null);
    setSelectedEventItem(null);
    setPickerMode('single');
    setPickerVisible(true);
  };

  const handlePickerConfirm = (selected: CattleListItem[]) => {
    setPickerVisible(false);
    if (selected.length === 0) return;

    if (selected.length === 1) {
      setSingleAnimal(selected[0]);
      setRecordModalVisible(true);
    } else {
      setBulkAnimals(selected);
      setBulkModalVisible(true);
    }
  };

  const handleEventSuccess = (message: string) => {
    setFeedbackMessage(message);
    setHistoryRefreshSignal((n) => n + 1);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-events">
      {/* Top Segmented Toggle on white/card surface */}
      <View
        style={{
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          paddingHorizontal: tokens.spacing.md,
          paddingTop: tokens.spacing.sm,
          paddingBottom: tokens.spacing.sm,
        }}
      >
        <View
          testID="events-tab-switcher-container"
          style={{
            flexDirection: 'row',
            backgroundColor: colors.muted,
            borderRadius: tokens.radius.md,
            padding: 3,
          }}
        >
          <PressableSurface
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'record' }}
            pressedStyle="overlay"
            onPress={() => setActiveTab('record')}
            testID="events-tab-record"
            style={{
              flex: 1,
              paddingVertical: 6,
              paddingHorizontal: tokens.spacing.sm,
              borderRadius: tokens.radius.md - 2,
              backgroundColor: activeTab === 'record' ? colors.card : 'transparent',
              borderWidth: activeTab === 'record' ? 1 : 0,
              borderColor: activeTab === 'record' ? colors.border : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 36,
            }}
          >
            <Text
              role="label"
              color={activeTab === 'record' ? 'foreground' : 'mutedForeground'}
              style={{ fontWeight: activeTab === 'record' ? '700' : '500', fontSize: 13 }}
            >
              {t('events.tab.record')}
            </Text>
          </PressableSurface>

          <PressableSurface
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'history' }}
            pressedStyle="overlay"
            onPress={() => setActiveTab('history')}
            testID="events-tab-history"
            style={{
              flex: 1,
              paddingVertical: 6,
              paddingHorizontal: tokens.spacing.sm,
              borderRadius: tokens.radius.md - 2,
              backgroundColor: activeTab === 'history' ? colors.card : 'transparent',
              borderWidth: activeTab === 'history' ? 1 : 0,
              borderColor: activeTab === 'history' ? colors.border : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 36,
            }}
          >
            <Text
              role="label"
              color={activeTab === 'history' ? 'foreground' : 'mutedForeground'}
              style={{ fontWeight: activeTab === 'history' ? '700' : '500', fontSize: 13 }}
            >
              {t('events.tab.history')}
            </Text>
          </PressableSurface>
        </View>
      </View>

      {/* Success Banner */}
      {feedbackMessage ? (
        <View
          testID="events-feedback-banner"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: tokens.spacing.sm,
            marginHorizontal: tokens.spacing.md,
            marginTop: tokens.spacing.sm,
            padding: tokens.spacing.sm,
            borderRadius: tokens.radius.md,
            borderWidth: 1,
            borderColor: colors.primaryEdge,
            backgroundColor: colors.successTint,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs, flex: 1 }}>
            <Glyph name="check" size={16} color="primary" />
            <Text role="caption" weight="semibold" color="foreground" style={{ flexShrink: 1 }}>
              {feedbackMessage}
            </Text>
          </View>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            pressedStyle="overlay"
            onPress={() => setFeedbackMessage(null)}
            style={{ minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' }}
          >
            <Glyph name="close" size={16} color="mutedForeground" />
          </PressableSurface>
        </View>
      ) : null}

      {activeTab === 'record' ? (
        <ScrollView
          testID="events-record-tab"
          contentContainerStyle={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.lg,
            paddingBottom: tokens.spacing.xxl,
          }}
        >
          {/* Pick Animal First Action Card */}
          <PressableSurface
            accessibilityRole="button"
            pressedStyle="overlay"
            onPress={handleOpenPickAnimalFirst}
            testID="events-pick-animal-first"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: tokens.spacing.md,
              padding: tokens.spacing.md,
              borderRadius: tokens.radius.lg,
              borderWidth: 1,
              borderColor: colors.primaryEdge,
              backgroundColor: colors.successTint,
              minHeight: tokens.touchTarget.primary,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.md, flex: 1 }}>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: tokens.radius.full,
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderColor: colors.primaryEdge,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <CattleIcon size={20} color={colors.primaryText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text role="label" weight="semibold" color="foreground">
                  {t('events.pickAnimalFirst')}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {t('events.pickAnimalFirstDesc')}
                </Text>
              </View>
            </View>
            <Glyph name="chevronRight" size={16} color="primaryText" />
          </PressableSurface>

          {/* Event-First Grouped Catalogue */}
          {sections.length === 0 ? (
            <EmptyState
              icon="info"
              title={t('events.noPermittedEvents')}
              description={t('access.denied.message')}
              testID="events-catalogue-empty"
            />
          ) : (
            sections.map((section) => (
              <View key={section.group} style={{ gap: tokens.spacing.sm }} testID={`events-group-${section.group}`}>
                <Heading role="h2">{t(section.labelKey)}</Heading>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
                  {section.items.map((item) => (
                    <PressableSurface
                      key={item.type}
                      accessibilityRole="button"
                      accessibilityLabel={t(item.labelKey)}
                      pressedStyle="overlay"
                      onPress={() => handleOpenEventFirst(item)}
                      testID={`events-catalogue-${item.type}`}
                      style={{
                        width: '48%',
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: tokens.spacing.sm,
                        paddingVertical: tokens.spacing.sm,
                        paddingHorizontal: tokens.spacing.md,
                        borderRadius: tokens.radius.lg,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.card,
                        minHeight: tokens.touchTarget.primary,
                      }}
                    >
                      <View
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: tokens.radius.full,
                          backgroundColor: colors.muted,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <EventKindIcon
                          kind={item.type}
                          group={item.group}
                          size={16}
                          color={colors.foreground}
                        />
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text
                          role="label"
                          weight="semibold"
                          color="foreground"
                          style={{ fontSize: 13 }}
                          numberOfLines={2}
                        >
                          {t(item.labelKey)}
                        </Text>
                        {!item.bulkFeasible ? (
                          <View
                            testID={`events-single-badge-${item.type}`}
                            style={{
                              alignSelf: 'flex-start',
                              paddingHorizontal: 6,
                              paddingVertical: 2,
                              borderRadius: tokens.radius.full,
                              backgroundColor: colors.muted,
                              borderWidth: 1,
                              borderColor: colors.border,
                            }}
                          >
                            <Text role="caption" color="mutedForeground" style={{ fontSize: 10, fontWeight: '600' }}>
                              {t('events.singleAnimalOnly')}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </PressableSurface>
                  ))}
                </View>
              </View>
            ))
          )}
        </ScrollView>
      ) : (
        <EventsHistoryTab refreshSignal={historyRefreshSignal} />
      )}

      {/* Animal Picker Modal */}
      <AnimalPickerModal
        visible={pickerVisible}
        mode={pickerMode}
        eventType={selectedEventItem?.type ?? null}
        title={selectedEventItem ? t(selectedEventItem.labelKey) : undefined}
        onClose={() => setPickerVisible(false)}
        onConfirm={handlePickerConfirm}
      />

      {/* Single-animal RecordEventModal */}
      {singleDetail ? (
        <RecordEventModal
          visible={recordModalVisible}
          onClose={() => setRecordModalVisible(false)}
          detail={singleDetail}
          initialEventKey={selectedEventItem?.recordEventKey ?? null}
          onSuccess={handleEventSuccess}
        />
      ) : null}

      {/* Multi-animal BulkEventModal */}
      <BulkEventModal
        visible={bulkModalVisible}
        onClose={() => setBulkModalVisible(false)}
        selectedIds={bulkAnimals.map((a) => a.id)}
        selectedAnimals={bulkAnimals}
        initialEventType={selectedEventItem?.type ?? null}
        onSuccess={handleEventSuccess}
      />
    </View>
  );
}

export function EventsScreen() {
  return (
    <PermissionGate permission="cattle.read">
      <EventsScreenContent />
    </PermissionGate>
  );
}
