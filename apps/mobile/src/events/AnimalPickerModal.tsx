import { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import type { CattleListItem } from '../cattle/cattle-model.ts';
import { useCattleList } from '../cattle/useCattleList.ts';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { SearchIcon } from '../milk/SearchIcon.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  PICKER_STATUS_FILTERS,
  PICKER_STATUS_LABEL_KEYS,
  defaultStatusFilterForEvent,
  filterPickerAnimals,
  parsePickerGroups,
  parsePickerSheds,
  type AnimalEventTypeKey,
  type PickerGroup,
  type PickerShed,
  type PickerStatusFilter,
} from './events-model.ts';

export interface AnimalPickerModalProps {
  visible: boolean;
  mode: 'multi' | 'single';
  eventType?: AnimalEventTypeKey | null;
  title?: string;
  onClose: () => void;
  onConfirm: (selected: CattleListItem[]) => void;
  testID?: string;
}

export function AnimalPickerModal({
  visible,
  mode,
  eventType = null,
  title,
  onClose,
  onConfirm,
  testID = 'animal-picker-modal',
}: AnimalPickerModalProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const sync = useSync();
  const { items: allCattle } = useCattleList();

  const [sheds, setSheds] = useState<PickerShed[]>([]);
  const [groups, setGroups] = useState<PickerGroup[]>([]);
  const [search, setSearch] = useState('');
  const [selectedShedId, setSelectedShedId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const defaultStatusFilter = useMemo(() => defaultStatusFilterForEvent(eventType), [eventType]);
  const [statusFilter, setStatusFilter] = useState<PickerStatusFilter>(() =>
    defaultStatusFilterForEvent(eventType),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!visible || !sync.ready) return;
    let active = true;
    void Promise.all([
      sync.readCache('sheds').catch(() => [] as Record<string, unknown>[]),
      sync.readCache('animalGroups').catch(() => [] as Record<string, unknown>[]),
    ]).then(([shedRows, groupRows]) => {
      if (!active) return;
      setSheds(parsePickerSheds(shedRows));
      setGroups(parsePickerGroups(groupRows));
    });
    return () => {
      active = false;
    };
  }, [visible, sync]);

  useEffect(() => {
    if (visible) {
      setStatusFilter(defaultStatusFilterForEvent(eventType));
    } else {
      setSearch('');
      setSelectedShedId(null);
      setSelectedGroupId(null);
      setStatusFilter('ALL');
      setSelectedIds(new Set());
    }
  }, [visible, eventType]);

  const filtered = useMemo(
    () =>
      filterPickerAnimals(allCattle, {
        search,
        shedId: selectedShedId,
        groupId: selectedGroupId,
        statusFilter,
      }),
    [allCattle, search, selectedShedId, selectedGroupId, statusFilter],
  );

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((cow) => selectedIds.has(cow.id));

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const cow of filtered) next.delete(cow.id);
      } else {
        for (const cow of filtered) next.add(cow.id);
      }
      return next;
    });
  };

  const handleRowPress = (cow: CattleListItem) => {
    if (mode === 'single') {
      onConfirm([cow]);
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cow.id)) next.delete(cow.id);
      else next.add(cow.id);
      return next;
    });
  };

  const handleContinue = () => {
    const selected = allCattle.filter((cow) => selectedIds.has(cow.id));
    if (selected.length === 0) return;
    onConfirm(selected);
  };

  const headerTitle =
    title ?? (mode === 'single' ? t('events.picker.singleTitle') : t('events.picker.title'));

  return (
    <SheetModal
      visible={visible}
      onRequestClose={onClose}
      scrollable={false}
      maxHeightFraction={0.9}
      testID={testID}
    >
      <View style={{ flexShrink: 1, gap: tokens.spacing.sm }}>
        {/* Header */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: tokens.spacing.sm,
          }}
        >
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
            <SheetTitle>{headerTitle}</SheetTitle>
            {mode === 'multi' && selectedIds.size > 0 ? (
              <StatusBadge
                tone="success"
                label={t('events.picker.selectedCount', { count: format.numberSafe(selectedIds.size) })}
                testID="animal-picker-selected-count"
              />
            ) : null}
          </View>
          <PressableSurface
            accessibilityRole="button"
            accessibilityLabel={t('common.cancel')}
            pressedStyle="overlay"
            onPress={onClose}
            testID="animal-picker-close"
            style={{
              minWidth: tokens.touchTarget.min,
              minHeight: tokens.touchTarget.min,
              borderRadius: tokens.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Glyph name="close" size={16} color="foreground" />
          </PressableSurface>
        </View>

        {/* Search */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: tokens.spacing.xs,
            borderWidth: 1,
            borderColor: colors.inputBorder,
            borderRadius: tokens.radius.md,
            backgroundColor: colors.card,
            paddingHorizontal: tokens.spacing.sm,
            minHeight: tokens.touchTarget.min,
          }}
        >
          <SearchIcon size={16} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t('events.picker.searchPlaceholder')}
            placeholderTextColor={colors.mutedForeground}
            testID="animal-picker-search"
            style={{
              flex: 1,
              color: colors.foreground,
              fontSize: 14,
              paddingVertical: tokens.spacing.xs,
            }}
          />
        </View>

        {/* Status Filter Chips (eligibility-aware, wrapping, 48dp touch targets) */}
        <View style={{ gap: tokens.spacing.xs }}>
          {defaultStatusFilter !== 'ALL' && statusFilter === defaultStatusFilter ? (
            <View
              testID="animal-picker-auto-filter-hint"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: tokens.spacing.xs,
                paddingHorizontal: tokens.spacing.sm,
                paddingVertical: 4,
                borderRadius: tokens.radius.sm,
                backgroundColor: colors.successTint,
                borderWidth: 1,
                borderColor: colors.primaryEdge,
              }}
            >
              <Text role="caption" color="primaryText" weight="semibold">
                {t('events.picker.autoFiltered')}
              </Text>
              <PressableSurface
                accessibilityRole="button"
                pressedStyle="overlay"
                onPress={() => setStatusFilter('ALL')}
                testID="animal-picker-override-all"
                style={{
                  minHeight: 32,
                  paddingHorizontal: tokens.spacing.sm,
                  borderRadius: tokens.radius.full,
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderColor: colors.primaryEdge,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="caption" weight="semibold" color="primaryText">
                  {t('events.picker.showAll')}
                </Text>
              </PressableSurface>
            </View>
          ) : null}

          <View
            testID="animal-picker-status-chips"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}
          >
            {PICKER_STATUS_FILTERS.map((key) => {
              const active = statusFilter === key;
              return (
                <PressableSurface
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  pressedStyle="overlay"
                  onPress={() => setStatusFilter(key)}
                  testID={`animal-picker-status-${key}`}
                  style={{
                    paddingHorizontal: tokens.spacing.md,
                    paddingVertical: tokens.spacing.xs,
                    minHeight: tokens.touchTarget.min,
                    borderRadius: tokens.radius.full,
                    borderWidth: 1,
                    borderColor: active ? colors.primaryEdge : colors.border,
                    backgroundColor: active ? colors.successTint : colors.card,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    role="caption"
                    weight={active ? 'semibold' : 'regular'}
                    color={active ? 'primaryText' : 'foreground'}
                  >
                    {t(PICKER_STATUS_LABEL_KEYS[key])}
                  </Text>
                </PressableSurface>
              );
            })}
          </View>
        </View>

        {/* Shed Filter */}
        {sheds.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: tokens.spacing.xs }}
          >
            <PressableSurface
              accessibilityRole="button"
              pressedStyle="overlay"
              onPress={() => setSelectedShedId(null)}
              testID="animal-picker-shed-ALL"
              style={{
                paddingHorizontal: tokens.spacing.md,
                paddingVertical: tokens.spacing.xs,
                minHeight: 36,
                borderRadius: tokens.radius.full,
                borderWidth: 1,
                borderColor: selectedShedId === null ? colors.primaryEdge : colors.border,
                backgroundColor: selectedShedId === null ? colors.successTint : colors.card,
                justifyContent: 'center',
              }}
            >
              <Text
                role="caption"
                weight={selectedShedId === null ? 'semibold' : 'regular'}
                color={selectedShedId === null ? 'primaryText' : 'foreground'}
              >
                {t('events.picker.allSheds')}
              </Text>
            </PressableSurface>
            {sheds.map((shed) => {
              const active = selectedShedId === shed.id;
              return (
                <PressableSurface
                  key={shed.id}
                  accessibilityRole="button"
                  pressedStyle="overlay"
                  onPress={() => setSelectedShedId(active ? null : shed.id)}
                  testID={`animal-picker-shed-${shed.id}`}
                  style={{
                    paddingHorizontal: tokens.spacing.md,
                    paddingVertical: tokens.spacing.xs,
                    minHeight: 36,
                    borderRadius: tokens.radius.full,
                    borderWidth: 1,
                    borderColor: active ? colors.primaryEdge : colors.border,
                    backgroundColor: active ? colors.successTint : colors.card,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    role="caption"
                    weight={active ? 'semibold' : 'regular'}
                    color={active ? 'primaryText' : 'foreground'}
                  >
                    {shed.name}
                  </Text>
                </PressableSurface>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Group Filter */}
        {groups.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: tokens.spacing.xs }}
          >
            <PressableSurface
              accessibilityRole="button"
              pressedStyle="overlay"
              onPress={() => setSelectedGroupId(null)}
              testID="animal-picker-group-ALL"
              style={{
                paddingHorizontal: tokens.spacing.md,
                paddingVertical: tokens.spacing.xs,
                minHeight: 36,
                borderRadius: tokens.radius.full,
                borderWidth: 1,
                borderColor: selectedGroupId === null ? colors.primaryEdge : colors.border,
                backgroundColor: selectedGroupId === null ? colors.successTint : colors.card,
                justifyContent: 'center',
              }}
            >
              <Text
                role="caption"
                weight={selectedGroupId === null ? 'semibold' : 'regular'}
                color={selectedGroupId === null ? 'primaryText' : 'foreground'}
              >
                {t('events.picker.allGroups')}
              </Text>
            </PressableSurface>
            {groups.map((grp) => {
              const active = selectedGroupId === grp.id;
              return (
                <PressableSurface
                  key={grp.id}
                  accessibilityRole="button"
                  pressedStyle="overlay"
                  onPress={() => setSelectedGroupId(active ? null : grp.id)}
                  testID={`animal-picker-group-${grp.id}`}
                  style={{
                    paddingHorizontal: tokens.spacing.md,
                    paddingVertical: tokens.spacing.xs,
                    minHeight: 36,
                    borderRadius: tokens.radius.full,
                    borderWidth: 1,
                    borderColor: active ? colors.primaryEdge : colors.border,
                    backgroundColor: active ? colors.successTint : colors.card,
                    justifyContent: 'center',
                  }}
                >
                  <Text
                    role="caption"
                    weight={active ? 'semibold' : 'regular'}
                    color={active ? 'primaryText' : 'foreground'}
                  >
                    {grp.name}
                  </Text>
                </PressableSurface>
              );
            })}
          </ScrollView>
        ) : null}

        {/* Multi-select toolbar */}
        {mode === 'multi' && filtered.length > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <PressableSurface
              accessibilityRole="button"
              pressedStyle="overlay"
              onPress={toggleSelectAll}
              testID="animal-picker-select-all"
              style={{
                minHeight: 40,
                paddingHorizontal: tokens.spacing.sm,
                justifyContent: 'center',
                borderRadius: tokens.radius.sm,
              }}
            >
              <Text role="label" weight="semibold" color="primaryText">
                {allFilteredSelected ? t('events.picker.deselectAll') : t('events.picker.selectAll')}
              </Text>
            </PressableSurface>
            <Text role="caption" color="mutedForeground">
              {format.numberSafe(filtered.length)}
            </Text>
          </View>
        ) : null}

        {/* List */}
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          style={{ maxHeight: 340 }}
          contentContainerStyle={{ gap: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}
          ListEmptyComponent={
            <View style={{ paddingVertical: tokens.spacing.xl, alignItems: 'center' }}>
              <Text role="body" color="mutedForeground">
                {t('events.picker.empty')}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isSelected = selectedIds.has(item.id);
            return (
              <PressableSurface
                accessibilityRole={mode === 'multi' ? 'checkbox' : 'button'}
                accessibilityState={mode === 'multi' ? { checked: isSelected } : undefined}
                pressedStyle="overlay"
                onPress={() => handleRowPress(item)}
                testID={`animal-picker-row-${item.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: tokens.spacing.sm,
                  paddingHorizontal: tokens.spacing.md,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: isSelected ? colors.primaryEdge : colors.border,
                  backgroundColor: isSelected ? colors.successTint : colors.card,
                  minHeight: tokens.touchTarget.min,
                  gap: tokens.spacing.sm,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text role="label" weight="semibold" color="foreground">
                    {item.tagNumber}
                    {item.name ? ` · ${item.name}` : ''}
                  </Text>
                  {item.shedName ? (
                    <Text role="caption" color="mutedForeground">
                      {item.shedName}
                    </Text>
                  ) : null}
                </View>

                {mode === 'multi' ? (
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: tokens.radius.sm,
                      borderWidth: isSelected ? 0 : 1.5,
                      borderColor: isSelected ? colors.primary : colors.inputBorder,
                      backgroundColor: isSelected ? colors.primary : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isSelected ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
                  </View>
                ) : (
                  <Glyph name="chevronRight" size={16} color="mutedForeground" />
                )}
              </PressableSurface>
            );
          }}
        />

        {/* Sticky Footer in multi mode */}
        {mode === 'multi' ? (
          <View
            style={{
              flexDirection: 'row',
              gap: tokens.spacing.sm,
              paddingTop: tokens.spacing.sm,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            <View style={{ flex: 1 }}>
              <Button
                label={t('common.cancel')}
                variant="secondary"
                size="md"
                fullWidth
                onPress={onClose}
                testID="animal-picker-cancel"
              />
            </View>
            <View style={{ flex: 2 }}>
              <Button
                label={t('events.picker.continue', { count: format.numberSafe(selectedIds.size) })}
                variant="primary"
                size="md"
                fullWidth
                disabled={selectedIds.size === 0}
                onPress={handleContinue}
                testID="animal-picker-continue"
              />
            </View>
          </View>
        ) : null}
      </View>
    </SheetModal>
  );
}
