/**
 * Recipe picker of the plan editor (T-20261222-galib-11). A plan line can be a prepared recipe (a Concentrate Mixer or a
 * Feed Mixture); this sheet lists them over `GET /feed/concentrations/page` (cursor-paged, searched on the server) so a farm
 * with many recipes never loads them all. A draft recipe is offered too, with its "Draft" badge: the plan line shows but
 * cannot be fed until the recipe is finalized (it has no batch). Tap a recipe to add it or take it out; the pinned footer
 * button closes (LESSONS 2026-12-16). Infinite scroll, no "Load more" button.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { parseInventoryPage } from '../inventory/inventory-model.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { RECIPE_KIND_LABEL, buildRecipeQuery, toRecipeRow, type RecipeRow } from './formulator-model.ts';
import { usePagedList } from './usePagedList.ts';

export interface RecipePickerSheetProps {
  visible: boolean;
  /** Recipe ids already in the plan. */
  selectedIds: ReadonlySet<string>;
  onToggle: (recipe: RecipeRow) => void;
  onClose: () => void;
}

const parseRecipes = (data: unknown, meta: unknown) => parseInventoryPage(data, meta, toRecipeRow);

export function RecipePickerSheet({ visible, selectedIds, onToggle, onClose }: RecipePickerSheetProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const buildQuery = useCallback((cursor: string | null) => buildRecipeQuery('ALL', search, cursor, 30), [search]);
  const list = usePagedList<RecipeRow>({ path: '/feed/concentrations/page', buildQuery, parse: parseRecipes, enabled: visible });

  let body;
  if (list.status === 'loading') {
    body = (
      <View style={{ paddingTop: tokens.spacing.sm }} testID="plan-recipe-picker-loading">
        <SkeletonList rows={6} />
      </View>
    );
  } else if (list.status === 'error') {
    body = <ErrorState kind="network" onRetry={list.reload} testID="plan-recipe-picker-error" />;
  } else {
    body = (
      <FlatList<RecipeRow>
        testID="plan-recipe-picker-list"
        data={list.items}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => {
          if (list.hasMore && !list.moreFailed) list.loadMore();
        }}
        onEndReachedThreshold={0.6}
        ListEmptyComponent={<EmptyState title={t('formulator.plans.recipePicker.empty')} testID="plan-recipe-picker-empty" />}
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
          const status = t(item.finalized ? 'formulator.status.finalized' : 'formulator.status.draft');
          return (
            <PressableSurface
              accessibilityRole="button"
              accessibilityLabel={`${item.name}. ${t(RECIPE_KIND_LABEL[item.kind])}. ${status}${added ? `. ${t('formulator.picker.added')}` : ''}`}
              accessibilityState={{ selected: added }}
              pressedStyle="overlay"
              onPress={() => onToggle(item)}
              testID={`plan-recipe-picker-item-${item.id}`}
              style={{
                minHeight: tokens.touchTarget.min + 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.sm,
                paddingVertical: tokens.spacing.xs + 2,
                paddingHorizontal: tokens.spacing.xs,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
                borderRadius: tokens.radius.md,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text role="body" color="popoverForeground" style={{ fontWeight: '700' }}>
                  {item.name}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {`${t(RECIPE_KIND_LABEL[item.kind])} · ${status}`}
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
    <SheetModal visible={visible} onRequestClose={onClose} scrollable={false} heightFraction={0.88} testID="plan-recipe-picker">
      <View style={{ flex: 1, gap: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <SheetTitle>{t('formulator.plans.recipePicker.title')}</SheetTitle>
          </View>
          <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" onPress={onClose} testID="plan-recipe-picker-close" />
        </View>
        <SearchField value={localSearch} onChangeText={setLocalSearch} placeholder={t('formulator.plans.recipePicker.search')} testID="plan-recipe-picker-search" />
        <View style={{ flex: 1, minHeight: 120 }}>{body}</View>
        <View style={{ paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
          <Button label={t('formulator.picker.done')} variant="primary" size="lg" onPress={onClose} testID="plan-recipe-picker-done" />
        </View>
      </View>
    </SheetModal>
  );
}
