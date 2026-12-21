/**
 * Feed picker of the recipe builder (T-20261221-galib-01). A sheet over `GET /inventory/feed-items/formulation`, which is
 * cursor-paged and searched on the server (so a farm with hundreds of items never loads them all). Every live item is
 * offered, stocked or not: stock never gates formulating (it only gates finalizing). Tap an item to add it or take it out
 * again; the footer button closes. Infinite scroll, no "Load more" button. Pinned footer (LESSONS 2026-12-16).
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { FEED_CLASS_KEYS, FEED_CLASS_OPTIONS, parseInventoryPage } from '../inventory/inventory-model.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { buildPickerQuery, toPickItem, type PickItem } from './formulator-model.ts';
import { usePagedList } from './usePagedList.ts';

export interface FeedItemPickerSheetProps {
  visible: boolean;
  /** Item ids already in the recipe. */
  selectedIds: ReadonlySet<string>;
  onToggle: (item: PickItem) => void;
  onClose: () => void;
}

const parsePickItems = (data: unknown, meta: unknown) => parseInventoryPage(data, meta, toPickItem);

export function FeedItemPickerSheet({ visible, selectedIds, onToggle, onClose }: FeedItemPickerSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [feedClass, setFeedClass] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const buildQuery = useCallback((cursor: string | null) => buildPickerQuery(search, feedClass, cursor), [search, feedClass]);
  const list = usePagedList<PickItem>({ path: '/inventory/feed-items/formulation', buildQuery, parse: parsePickItems, enabled: visible });

  const classOptions: FilterChipOption<string>[] = FEED_CLASS_OPTIONS.map((o) => ({
    key: o.value,
    label: t(o.labelKey),
    testID: `formulator-picker-class-${o.value || 'all'}`,
  }));

  let body;
  if (list.status === 'loading') {
    body = (
      <View style={{ paddingTop: tokens.spacing.sm }} testID="formulator-picker-loading">
        <SkeletonList rows={6} />
      </View>
    );
  } else if (list.status === 'error') {
    body = <ErrorState kind="network" onRetry={list.reload} testID="formulator-picker-error" />;
  } else {
    body = (
      <FlatList<PickItem>
        testID="formulator-picker-list"
        data={list.items}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => {
          if (list.hasMore && !list.moreFailed) list.loadMore();
        }}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={<EmptyState title={t('formulator.picker.empty')} testID="formulator-picker-empty" />}
        ListFooterComponent={
          list.loadingMore ? (
            <View style={{ paddingVertical: tokens.spacing.md, alignItems: 'center' }}>
              <ActivityIndicator color={colors.primary} accessibilityLabel={t('inventory.loading')} />
            </View>
          ) : list.moreFailed ? (
            <View style={{ paddingVertical: tokens.spacing.md, alignItems: 'center', gap: tokens.spacing.xs }}>
              <Text role="caption" color="destructiveText">
                {t('formulator.loadMoreFailed')}
              </Text>
              <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={list.loadMore} />
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const added = selectedIds.has(item.id);
          const classKey = FEED_CLASS_KEYS[item.feedClass];
          const dm = item.nutrition?.dmPct ?? null;
          const parts = [
            classKey ? t(classKey) : item.feedClass,
            dm !== null ? t('formulator.picker.dm', { dm: format.numberSafe(dm, { fractionDigits: 1 }) }) : t('formulator.picker.noProfile'),
            item.pricePerKg !== null ? t('formulator.picker.price', { price: format.moneySafe(item.pricePerKg) }) : t('formulator.picker.noPrice'),
          ];
          return (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={`${item.name}. ${parts.join(', ')}${added ? `. ${t('formulator.picker.added')}` : ''}`}
              accessibilityState={{ selected: added }}
              pressedStyle="overlay"
              onPress={() => onToggle(item)}
              testID={`formulator-picker-item-${item.id}`}
              style={{
                minHeight: tokens.touchTarget.min + 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.sm,
                paddingVertical: tokens.spacing.xs + 2,
                paddingHorizontal: tokens.spacing.xs,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text role="body" color="popoverForeground" style={{ fontWeight: '700' }}>
                  {item.name}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {parts.join(' · ')}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {t('formulator.picker.stock', { kg: format.numberSafe(item.stockKg, { fractionDigits: 1 }) })}
                </Text>
              </View>
              {added ? <StatusBadge tone="success" label={t('formulator.picker.added')} singleLine /> : null}
            </PressableSurface>
          );
        }}
      />
    );
  }

  return (
    <SheetModal visible={visible} onRequestClose={onClose} scrollable={false} heightFraction={0.88} testID="formulator-picker">
      <View style={{ flex: 1, gap: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SheetTitle>{t('formulator.picker.title')}</SheetTitle>
          </View>
          <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" onPress={onClose} testID="formulator-picker-close" />
        </View>
        <SearchField value={localSearch} onChangeText={setLocalSearch} placeholder={t('formulator.picker.search')} testID="formulator-picker-search" />
        <FilterChips options={classOptions} selected={feedClass} onSelect={setFeedClass} accessibilityLabel={t('formulator.picker.classes')} testID="formulator-picker-classes" />
        <View style={{ flex: 1, minHeight: 120 }}>{body}</View>
        <View style={{ paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button label={t('formulator.picker.done')} variant="primary" size="lg" onPress={onClose} testID="formulator-picker-done" />
        </View>
      </View>
    </SheetModal>
  );
}
