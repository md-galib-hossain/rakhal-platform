/**
 * The "Add feed" view of the feed configuration sheet (T-20261216-galib-07), modelled on the web feeding grid's picker:
 * a search box, All / Feed plans / Purchased items filters, and a multi-select list. A feed item is a checkbox row (tap
 * to add, tap again to remove, with its stock beside it); a feed plan row applies the plan's items to this animal.
 * The footer is fixed (never scrolls with the list): the count, Clear, Cancel (undo this picker's changes) and Done.
 */
import { useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState } from '../components/feedback/StateMessage.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { FEED_CLASS_KEYS } from '../inventory/inventory-model.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FeedFormSheet } from '../inventory/FeedEquipFormSheets.tsx';
import { groupSources, hasSource, matchesQuery, type FeedCow, type PickerFilter, type PlanOption } from './feed-model.ts';
import type { useFeedScreen } from './useFeedScreen.ts';
import { SkeletonList } from '../components/display/Skeleton.tsx';

type Feed = ReturnType<typeof useFeedScreen>;

function CheckBox({ checked }: { checked: boolean }) {
  const { colors, tokens } = useTheme();
  return (
    <View
      style={{
        width: 24,
        height: 24,
        borderRadius: tokens.radius.sm,
        borderWidth: 2,
        borderColor: checked ? colors.primary : colors.inputBorder,
        backgroundColor: checked ? colors.primary : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {checked ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
    </View>
  );
}

export function FeedPickerView({
  cow,
  f,
  onDone,
  onCancel,
}: {
  cow: FeedCow;
  f: Feed;
  onDone: () => void;
  /** Discard what this picker changed (the view restores the animal as she was) and go back. */
  onCancel: () => void;
}) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PickerFilter>('all');
  const [creating, setCreating] = useState(false);
  const lines = f.linesByCow[cow.cattle_id] ?? [];
  const count = lines.length;
  // What she looked like when the picker opened, so Cancel can put it back.
  const snapshot = useRef({
    lines,
    planName: f.planNames[cow.cattle_id] ?? null,
    ticked: f.selected.has(cow.cattle_id),
  });

  const classes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of f.sources) counts.set(s.feedClass, (counts.get(s.feedClass) ?? 0) + 1);
    return [...counts.entries()];
  }, [f.sources]);

  const chips = useMemo(
    () => [
      { key: 'all', label: t('feed.filterAll'), testID: 'feed-picker-all' },
      { key: 'plans', label: t('feed.plansHeading'), testID: 'feed-picker-plans' },
      ...classes.map(([cls]) => ({ key: `class:${cls}`, label: classLabel(cls, t), testID: `feed-picker-class-${cls}` })),
    ],
    [classes, t],
  );

  const plans = useMemo(
    () => (filter === 'all' || filter === 'plans' ? f.plans.filter((p) => matchesQuery(query, p.name)) : []),
    [f.plans, filter, query],
  );
  // One group per feed class, in the order the classes first appear: the same grouping as the web picker.
  const groups = useMemo(() => groupSources(f.sources, filter, query, (cls) => classLabel(cls, t)), [f.sources, filter, query, t]);

  const planKg = (p: PlanOption) => p.lines.reduce((sum, l) => sum + l.kgPerDay, 0);
  const rowStyle = (on: boolean) => ({
    minHeight: tokens.touchTarget.min,
    paddingVertical: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
    borderWidth: 1,
    borderRadius: tokens.radius.md,
    borderColor: on ? colors.primary : colors.border,
    backgroundColor: on ? colors.successTint : colors.card,
  });

  return (
    <View style={{ flex: 1, gap: tokens.spacing.sm }} testID="feed-add-view">
      <SheetTitle>{t('feed.addSheetTitle', { animal: cow.name ?? cow.tag_number })}</SheetTitle>

      {f.sourcesState === 'error' ? (
        <View style={{ gap: tokens.spacing.sm }}>
          <Text color="destructive">{t('feed.sourcesFailed')}</Text>
          <Button label={t('common.retry')} variant="secondary" onPress={f.retrySources} testID="feed-sources-retry" />
        </View>
      ) : f.sourcesState !== 'ready' ? (
        <View testID="feed-picker-loading">
          <SkeletonList rows={5} />
        </View>
      ) : (
        <>
          <SearchField value={query} onChangeText={setQuery} placeholder={t('feed.searchItems')} testID="feed-picker-search" />
          <FilterChips options={chips} selected={filter} onSelect={setFilter} accessibilityLabel={t('feed.filter')} />
          {f.canCreateItem ? (
            <Button
              label={t('feed.createItem')}
              variant="secondary"
              size="md"
              onPress={() => setCreating(true)}
              disabled={f.offline}
              testID="feed-picker-create"
            />
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: tokens.spacing.sm, paddingBottom: tokens.spacing.sm }}
            keyboardShouldPersistTaps="handled"
            testID="feed-picker-list"
          >
            {plans.length === 0 && groups.length === 0 ? (
              <EmptyState title={t('feed.noItemsFound')} testID="feed-picker-empty" />
            ) : null}

            {plans.length > 0 ? (
              <View style={{ gap: tokens.spacing.xs }}>
                <Text role="label" weight="semibold" color="mutedForeground">
                  {t('feed.plansHeading')}
                </Text>
                {plans.map((p) => (
                  <PressableSurface
                    key={p.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}. ${t('feed.applyPlan')}`}
                    pressedStyle="overlay"
                    onPress={() => f.applyPlan(cow.cattle_id, p)}
                    disabled={p.lines.length === 0}
                    testID={`feed-plan-${p.id}`}
                    style={{ ...rowStyle(false), justifyContent: 'center', gap: 2 }}
                  >
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.xs }}>
                      <Text weight="semibold" style={{ flexShrink: 1 }}>
                        {p.name}
                      </Text>
                      <StatusBadge tone="info" label={t('feed.tagPlan')} />
                    </View>
                    <Text role="caption" color="mutedForeground">
                      {t('feed.planFeedsKg', { count: format.number(p.lines.length), kg: format.number(planKg(p), { fractionDigits: 1 }) })}
                      {p.skippedLines > 0 ? ` · ${t('feed.planSkipped', { count: format.number(p.skippedLines) })}` : ''}
                    </Text>
                  </PressableSurface>
                ))}
              </View>
            ) : null}

            {groups.map((g) => (
              <View key={g.cls} style={{ gap: tokens.spacing.xs }} testID={`feed-picker-group-${g.cls}`}>
                <Text role="label" weight="semibold" color="mutedForeground">
                  {classLabel(g.cls, t)}
                </Text>
                {g.items.map((s) => {
                  const checked = hasSource(lines, { sourceType: 'FEED_ITEM', itemId: s.id });
                  return (
                    <PressableSurface
                      key={s.id}
                      accessibilityRole="checkbox"
                      accessibilityLabel={[s.name, s.concentrateMix ? t('inventory.feed.concentrateMix') : null, s.inStock ? null : t('feed.outOfStock')]
                        .filter(Boolean)
                        .join(', ')}
                      accessibilityState={{ checked }}
                      pressedStyle="overlay"
                      onPress={() => f.toggleSource(cow.cattle_id, s)}
                      testID={`feed-item-${s.id}`}
                      style={{ ...rowStyle(checked), flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text weight="semibold" style={{ flexShrink: 1 }}>
                          {s.name}
                        </Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.xs }}>
                          {s.inStock ? (
                            <Text role="caption" color="success">
                              {s.stockKg !== null
                                ? t('feed.stockKg', { kg: format.number(s.stockKg, { fractionDigits: 1 }) })
                                : t('feed.stockUnknown')}
                            </Text>
                          ) : (
                            <StatusBadge tone="destructive" label={t('feed.outOfStock')} testID={`feed-item-out-${s.id}`} />
                          )}
                          {s.concentrateMix ? (
                            <StatusBadge tone="info" label={t('inventory.feed.concentrateMix')} testID={`feed-item-mix-${s.id}`} />
                          ) : null}
                        </View>
                      </View>
                      <CheckBox checked={checked} />
                    </PressableSurface>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </>
      )}

      {/* Fixed footer: never scrolls away with the list. */}
      <View
        style={{
          gap: tokens.spacing.xs,
          paddingTop: tokens.spacing.sm,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
          <Text color="mutedForeground" style={{ flex: 1 }} testID="feed-picker-count">
            {count > 0 ? t('feed.pickedCount', { count: format.number(count) }) : ''}
          </Text>
          {count > 0 ? (
            <Button label={t('feed.clearAll')} variant="ghost" size="md" onPress={() => f.clearLines(cow.cattle_id)} testID="feed-picker-clear" />
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button
              label={t('common.cancel')}
              variant="secondary"
              size="lg"
              fullWidth
              onPress={() => {
                f.restoreCow(cow.cattle_id, snapshot.current);
                onCancel();
              }}
              testID="feed-picker-cancel"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('feed.doneEditing')} size="lg" fullWidth onPress={onDone} testID="feed-add-back" />
          </View>
        </View>
      </View>
      <FeedFormSheet
        visible={creating}
        mode="create"
        initialName={query}
        onClose={() => setCreating(false)}
        onSuccess={(_message, created) => {
          setCreating(false);
          if (!created) return;
          // The new item is selected at once; the list refreshes quietly so it also shows up (zero stock) in the groups.
          void f.refreshSources();
          f.addSource(cow.cattle_id, {
            id: created.id,
            name: created.name,
            stockKg: null,
            feedClass: 'OTHER',
            inStock: false,
            concentrateMix: false,
          });
        }}
      />
    </View>
  );
}

function classLabel(feedClass: string, t: ReturnType<typeof useLocale>['t']): string {
  const key = FEED_CLASS_KEYS[feedClass];
  return key ? t(key) : feedClass;
}
