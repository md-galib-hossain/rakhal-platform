/**
 * The "Add feed" view of the feed configuration sheet (T-20261216-galib-07), modelled on the web feeding grid's picker:
 * a search box, All / Feed plans / Purchased items filters, and a multi-select list. A feed item is a checkbox row (tap
 * to add, tap again to remove, with its stock beside it); a feed plan row applies the plan's items to this animal.
 * The footer has Clear (remove everything this animal is set to eat) and Done with the count.
 */
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { FEED_CLASS_KEYS } from '../inventory/inventory-model.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { hasSource, matchesQuery, type FeedCow, type PickerFilter, type PlanOption, type SourceOption } from './feed-model.ts';
import type { useFeedScreen } from './useFeedScreen.ts';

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

export function FeedPickerView({ cow, f, onDone }: { cow: FeedCow; f: Feed; onDone: () => void }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PickerFilter>('all');
  const lines = f.linesByCow[cow.cattle_id] ?? [];
  const count = lines.length;

  const plans = useMemo(
    () => (filter === 'items' ? [] : f.plans.filter((p) => matchesQuery(query, p.name))),
    [f.plans, filter, query],
  );
  const items = useMemo(
    () =>
      filter === 'plans'
        ? []
        : f.sources.filter((s) => matchesQuery(query, s.name, className(s, t))),
    [f.sources, filter, query, t],
  );

  const planKg = (p: PlanOption) => p.lines.reduce((sum, l) => sum + l.kgPerDay, 0);

  return (
    <View style={{ gap: tokens.spacing.md }} testID="feed-add-view">
      <SheetTitle>{t('feed.addSheetTitle', { animal: cow.name ?? cow.tag_number })}</SheetTitle>

      {f.sourcesState === 'error' ? (
        <View style={{ gap: tokens.spacing.sm }}>
          <Text color="destructive">{t('feed.sourcesFailed')}</Text>
          <Button label={t('common.retry')} variant="secondary" onPress={f.retrySources} testID="feed-sources-retry" />
        </View>
      ) : f.sourcesState !== 'ready' ? (
        <Text color="mutedForeground">{t('common.loading')}</Text>
      ) : (
        <>
          <TextField
            label={t('feed.searchItems')}
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            testID="feed-picker-search"
          />
          <ChipGroup accessibilityLabel={t('feed.filter')}>
            <Chip label={t('feed.filterAll')} selected={filter === 'all'} onPress={() => setFilter('all')} testID="feed-picker-all" />
            <Chip label={t('feed.plansHeading')} selected={filter === 'plans'} onPress={() => setFilter('plans')} testID="feed-picker-plans" />
            <Chip label={t('feed.itemsHeading')} selected={filter === 'items'} onPress={() => setFilter('items')} testID="feed-picker-items" />
          </ChipGroup>

          {plans.length === 0 && items.length === 0 ? (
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
                  style={{
                    minHeight: tokens.touchTarget.min,
                    justifyContent: 'center',
                    gap: 2,
                    paddingVertical: tokens.spacing.xs,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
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

          {items.length > 0 ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" weight="semibold" color="mutedForeground">
                {t('feed.itemsHeading')}
              </Text>
              {items.map((s) => {
                const checked = hasSource(lines, { sourceType: 'FEED_ITEM', itemId: s.id });
                const inStock = s.stockKg === null || s.stockKg > 0;
                return (
                  <PressableSurface
                    key={s.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={s.name}
                    accessibilityState={{ checked }}
                    pressedStyle="overlay"
                    onPress={() => f.toggleSource(cow.cattle_id, s)}
                    testID={`feed-item-${s.id}`}
                    style={{
                      minHeight: tokens.touchTarget.min,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: tokens.spacing.sm,
                      paddingVertical: tokens.spacing.xs,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs, flexWrap: 'wrap' }}>
                        <Text weight="semibold" style={{ flexShrink: 1 }}>
                          {s.name}
                        </Text>
                        <StatusBadge tone="neutral" label={className(s, t)} />
                      </View>
                      <Text role="caption" color={inStock ? 'success' : 'destructive'}>
                        {!inStock
                          ? t('feed.outOfStock')
                          : s.stockKg !== null
                            ? t('feed.stockKg', { kg: format.number(s.stockKg, { fractionDigits: 1 }) })
                            : t('feed.stockUnknown')}
                      </Text>
                    </View>
                    <CheckBox checked={checked} />
                  </PressableSurface>
                );
              })}
            </View>
          ) : null}
        </>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs, flexShrink: 1 }}>
          {count > 0 ? (
            <Button
              label={t('feed.clearAll')}
              variant="ghost"
              size="md"
              onPress={() => f.clearLines(cow.cattle_id)}
              testID="feed-picker-clear"
            />
          ) : null}
          <Text color="mutedForeground" testID="feed-picker-count">
            {count > 0 ? t('feed.pickedCount', { count: format.number(count) }) : ''}
          </Text>
        </View>
        <Button label={t('feed.doneEditing')} onPress={onDone} testID="feed-add-back" />
      </View>
    </View>
  );
}

function className(s: SourceOption, t: ReturnType<typeof useLocale>['t']): string {
  const key = FEED_CLASS_KEYS[s.feedClass];
  return key ? t(key) : s.feedClass;
}
