import { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, TextInput, View } from 'react-native';
import {
  categoryKey,
  humanize,
  primaryBadge,
  type CattleListItem,
} from '../cattle/cattle-model.ts';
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
  const [openFilter, setOpenFilter] = useState<'status' | 'shed' | 'group' | null>(null);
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
      setOpenFilter(null);
    } else {
      setSearch('');
      setSelectedShedId(null);
      setSelectedGroupId(null);
      setStatusFilter('ALL');
      setOpenFilter(null);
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

  const selectedShedName = useMemo(
    () => sheds.find((s) => s.id === selectedShedId)?.name ?? null,
    [sheds, selectedShedId],
  );
  const selectedGroupName = useMemo(
    () => groups.find((g) => g.id === selectedGroupId)?.name ?? null,
    [groups, selectedGroupId],
  );
  const isAutoFiltered = defaultStatusFilter !== 'ALL' && statusFilter === defaultStatusFilter;

  const statusActive = statusFilter !== 'ALL';
  const shedActive = selectedShedId !== null;
  const groupActive = selectedGroupId !== null;

  const filterButtons = [
    {
      key: 'status' as const,
      active: statusActive,
      label: statusActive
        ? `${t('events.picker.filter.status')}: ${t(PICKER_STATUS_LABEL_KEYS[statusFilter])}`
        : t('events.picker.filter.status'),
    },
    {
      key: 'shed' as const,
      active: shedActive,
      label: selectedShedName ?? t('events.picker.filter.shed'),
    },
    {
      key: 'group' as const,
      active: groupActive,
      label: selectedGroupName ?? t('events.picker.filter.group'),
    },
  ];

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

        {/* Row 2: Compact 3-dropdown Filter Bar */}
        <View
          testID="animal-picker-filter-bar"
          style={{ flexDirection: 'row', gap: tokens.spacing.xs }}
        >
          {filterButtons.map((btn) => {
            const isOpen = openFilter === btn.key;
            const highlighted = btn.active || isOpen;
            return (
              <PressableSurface
                key={btn.key}
                accessibilityRole="button"
                accessibilityState={{ expanded: isOpen, selected: btn.active }}
                pressedStyle="overlay"
                onPress={() => setOpenFilter((prev) => (prev === btn.key ? null : btn.key))}
                testID={`animal-picker-filter-${btn.key}`}
                style={{
                  flex: 1,
                  minHeight: 44,
                  paddingHorizontal: tokens.spacing.sm,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: highlighted ? colors.primaryEdge : colors.border,
                  backgroundColor: btn.active ? colors.successTint : colors.card,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                }}
              >
                <Text
                  role="caption"
                  weight={highlighted ? 'semibold' : 'regular'}
                  color={btn.active ? 'primaryText' : 'foreground'}
                  numberOfLines={1}
                  style={{ flex: 1 }}
                >
                  {btn.label}
                </Text>
                <View style={{ transform: [{ rotate: isOpen ? '-90deg' : '90deg' }] }}>
                  <Glyph
                    name="chevronRight"
                    size={16}
                    color={btn.active ? 'primaryText' : 'mutedForeground'}
                  />
                </View>
              </PressableSurface>
            );
          })}
        </View>

        {/* Inline Filter Selector OR Toolbar + Animal List */}
        {openFilter !== null ? (
          <View
            testID={`animal-picker-dropdown-${openFilter}`}
            style={{
              maxHeight: 340,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: tokens.radius.md,
              backgroundColor: colors.card,
              overflow: 'hidden',
            }}
          >
            <ScrollView
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={{ paddingVertical: tokens.spacing.xs }}
            >
              {openFilter === 'status'
                ? PICKER_STATUS_FILTERS.map((key) => {
                    const active = statusFilter === key;
                    const count = filterPickerAnimals(allCattle, {
                      search,
                      shedId: selectedShedId,
                      groupId: selectedGroupId,
                      statusFilter: key,
                    }).length;
                    return (
                      <PressableSurface
                        key={key}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        pressedStyle="overlay"
                        onPress={() => {
                          setStatusFilter(key);
                          setOpenFilter(null);
                        }}
                        testID={`animal-picker-status-${key}`}
                        style={{
                          minHeight: 44,
                          paddingHorizontal: tokens.spacing.md,
                          paddingVertical: tokens.spacing.sm,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: active ? colors.successTint : 'transparent',
                          gap: tokens.spacing.sm,
                        }}
                      >
                        <Text
                          role="label"
                          weight={active ? 'semibold' : 'regular'}
                          color={active ? 'primaryText' : 'foreground'}
                          style={{ flex: 1 }}
                        >
                          {t(PICKER_STATUS_LABEL_KEYS[key])}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                          <Text role="caption" color={active ? 'primaryText' : 'mutedForeground'}>
                            {format.numberSafe(count)}
                          </Text>
                          {active ? <Glyph name="check" size={16} color="primaryText" /> : null}
                        </View>
                      </PressableSurface>
                    );
                  })
                : null}

              {openFilter === 'shed' ? (
                <>
                  <PressableSurface
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selectedShedId === null }}
                    pressedStyle="overlay"
                    onPress={() => {
                      setSelectedShedId(null);
                      setOpenFilter(null);
                    }}
                    testID="animal-picker-shed-ALL"
                    style={{
                      minHeight: 44,
                      paddingHorizontal: tokens.spacing.md,
                      paddingVertical: tokens.spacing.sm,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: selectedShedId === null ? colors.successTint : 'transparent',
                      gap: tokens.spacing.sm,
                    }}
                  >
                    <Text
                      role="label"
                      weight={selectedShedId === null ? 'semibold' : 'regular'}
                      color={selectedShedId === null ? 'primaryText' : 'foreground'}
                      style={{ flex: 1 }}
                    >
                      {t('events.picker.allSheds')}
                    </Text>
                    {selectedShedId === null ? (
                      <Glyph name="check" size={16} color="primaryText" />
                    ) : null}
                  </PressableSurface>
                  {sheds.map((shed) => {
                    const active = selectedShedId === shed.id;
                    const count = filterPickerAnimals(allCattle, {
                      search,
                      shedId: shed.id,
                      groupId: selectedGroupId,
                      statusFilter,
                    }).length;
                    return (
                      <PressableSurface
                        key={shed.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        pressedStyle="overlay"
                        onPress={() => {
                          setSelectedShedId(shed.id);
                          setOpenFilter(null);
                        }}
                        testID={`animal-picker-shed-${shed.id}`}
                        style={{
                          minHeight: 44,
                          paddingHorizontal: tokens.spacing.md,
                          paddingVertical: tokens.spacing.sm,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: active ? colors.successTint : 'transparent',
                          gap: tokens.spacing.sm,
                        }}
                      >
                        <Text
                          role="label"
                          weight={active ? 'semibold' : 'regular'}
                          color={active ? 'primaryText' : 'foreground'}
                          style={{ flex: 1 }}
                        >
                          {shed.name}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                          <Text role="caption" color={active ? 'primaryText' : 'mutedForeground'}>
                            {format.numberSafe(count)}
                          </Text>
                          {active ? <Glyph name="check" size={16} color="primaryText" /> : null}
                        </View>
                      </PressableSurface>
                    );
                  })}
                </>
              ) : null}

              {openFilter === 'group' ? (
                <>
                  <PressableSurface
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selectedGroupId === null }}
                    pressedStyle="overlay"
                    onPress={() => {
                      setSelectedGroupId(null);
                      setOpenFilter(null);
                    }}
                    testID="animal-picker-group-ALL"
                    style={{
                      minHeight: 44,
                      paddingHorizontal: tokens.spacing.md,
                      paddingVertical: tokens.spacing.sm,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: selectedGroupId === null ? colors.successTint : 'transparent',
                      gap: tokens.spacing.sm,
                    }}
                  >
                    <Text
                      role="label"
                      weight={selectedGroupId === null ? 'semibold' : 'regular'}
                      color={selectedGroupId === null ? 'primaryText' : 'foreground'}
                      style={{ flex: 1 }}
                    >
                      {t('events.picker.allGroups')}
                    </Text>
                    {selectedGroupId === null ? (
                      <Glyph name="check" size={16} color="primaryText" />
                    ) : null}
                  </PressableSurface>
                  {groups.map((grp) => {
                    const active = selectedGroupId === grp.id;
                    const count = filterPickerAnimals(allCattle, {
                      search,
                      shedId: selectedShedId,
                      groupId: grp.id,
                      statusFilter,
                    }).length;
                    return (
                      <PressableSurface
                        key={grp.id}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
                        pressedStyle="overlay"
                        onPress={() => {
                          setSelectedGroupId(grp.id);
                          setOpenFilter(null);
                        }}
                        testID={`animal-picker-group-${grp.id}`}
                        style={{
                          minHeight: 44,
                          paddingHorizontal: tokens.spacing.md,
                          paddingVertical: tokens.spacing.sm,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          backgroundColor: active ? colors.successTint : 'transparent',
                          gap: tokens.spacing.sm,
                        }}
                      >
                        <Text
                          role="label"
                          weight={active ? 'semibold' : 'regular'}
                          color={active ? 'primaryText' : 'foreground'}
                          style={{ flex: 1 }}
                        >
                          {grp.name}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                          <Text role="caption" color={active ? 'primaryText' : 'mutedForeground'}>
                            {format.numberSafe(count)}
                          </Text>
                          {active ? <Glyph name="check" size={16} color="primaryText" /> : null}
                        </View>
                      </PressableSurface>
                    );
                  })}
                </>
              ) : null}
            </ScrollView>
          </View>
        ) : (
          <>
            {/* Toolbar: Select All (multi) + Auto-filtered Reset + Count */}
            {(mode === 'multi' && filtered.length > 0) || isAutoFiltered ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: tokens.spacing.sm,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
                  {mode === 'multi' && filtered.length > 0 ? (
                    <PressableSurface
                      accessibilityRole="button"
                      pressedStyle="overlay"
                      onPress={toggleSelectAll}
                      testID="animal-picker-select-all"
                      style={{
                        minHeight: 36,
                        paddingHorizontal: tokens.spacing.sm,
                        justifyContent: 'center',
                        borderRadius: tokens.radius.sm,
                      }}
                    >
                      <Text role="label" weight="semibold" color="primaryText">
                        {allFilteredSelected
                          ? t('events.picker.deselectAll')
                          : t('events.picker.selectAll')}
                      </Text>
                    </PressableSurface>
                  ) : null}
                  {isAutoFiltered ? (
                    <Text role="caption" color="primaryText" testID="animal-picker-auto-filter-hint">
                      {t('events.picker.autoFiltered')}
                    </Text>
                  ) : null}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                  {isAutoFiltered ? (
                    <PressableSurface
                      accessibilityRole="button"
                      pressedStyle="overlay"
                      onPress={() => setStatusFilter('ALL')}
                      testID="animal-picker-override-all"
                      style={{
                        minHeight: 36,
                        paddingHorizontal: tokens.spacing.sm,
                        justifyContent: 'center',
                        borderRadius: tokens.radius.sm,
                      }}
                    >
                      <Text role="caption" weight="semibold" color="primaryText">
                        {t('events.picker.reset')}
                      </Text>
                    </PressableSurface>
                  ) : null}
                  <Text role="caption" color="mutedForeground">
                    {format.numberSafe(filtered.length)}
                  </Text>
                </View>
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
                const catKey = categoryKey(item.animalCategory);
                const catLabel = catKey
                  ? t(catKey)
                  : item.animalCategory
                    ? humanize(item.animalCategory)
                    : null;
                const badge = primaryBadge(item);
                const statusLabel = badge.labelKey
                  ? t(badge.labelKey)
                  : badge.raw
                    ? humanize(badge.raw)
                    : null;
                const subtitle = [catLabel, item.shedName, statusLabel].filter(Boolean).join(' · ');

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
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text role="label" weight="semibold" color="foreground" numberOfLines={1}>
                        {item.tagNumber}
                        {item.name ? ` · ${item.name}` : ''}
                      </Text>
                      {subtitle ? (
                        <Text role="caption" color="mutedForeground" numberOfLines={1}>
                          {subtitle}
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
                        {isSelected ? (
                          <Glyph name="check" size={16} color="primaryForeground" />
                        ) : null}
                      </View>
                    ) : (
                      <Glyph name="chevronRight" size={16} color="mutedForeground" />
                    )}
                  </PressableSurface>
                );
              }}
            />
          </>
        )}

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
