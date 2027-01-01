/**
 * Feeding screen (WP11 / T3, redesigned T-20261216-galib-04), online-only. One list of animals. Each animal opens to her
 * own feed lines: a feed plan only pre-fills them (tag "Plan"), and anything can be changed, removed or added (tag
 * "Extra"), so an animal can be fed with a plan, without one, or both. One bar saves the day for every ticked animal.
 * The server owns nutrients, cost and stock; this screen shows what it returns. Offline: Save is disabled with a reason.
 */
import { useState } from 'react';
import { SectionList, View, useWindowDimensions } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { DatePill } from '../components/forms/DatePill.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/index.ts';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { totalKg, type FeedCow } from './feed-model.ts';
import { FeedConfigSheet } from './FeedConfigSheet.tsx';
import { FeedNutritionSheet, NutrientStrip } from './NutrientViews.tsx';
import { useFeedScreen } from './useFeedScreen.ts';
import { ListToolbar, useToolbarSearch } from '../components/actions/ListToolbar.tsx';
import { SkeletonBlock, SkeletonGroup } from '../components/display/Skeleton.tsx';

export interface FeedScreenProps {
  /** Farm day `YYYY-MM-DD` the screen opens on (injected so tests are deterministic). */
  today: string;
}

type Feed = ReturnType<typeof useFeedScreen>;

function Checkbox({ checked, label, onPress, testID }: { checked: boolean; label: string; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={{
        minWidth: tokens.touchTarget.min,
        minHeight: tokens.touchTarget.min,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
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
    </PressableSurface>
  );
}

/** One KPI. At large font scale the three tiles cannot sit side by side (a word breaks mid-letter), so they stack as label-left, value-right rows. */
function StatTile({ label, value, testID, wide = false }: { label: string; value: string; testID: string; wide?: boolean }) {
  const { tokens } = useTheme();
  if (wide) {
    return (
      <Card testID={testID} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <Text color="mutedForeground" style={{ flexShrink: 1 }}>
          {label}
        </Text>
        <Text role="title" weight="semibold">
          {value}
        </Text>
      </Card>
    );
  }
  return (
    <Card testID={testID} style={{ flexGrow: 1, flexBasis: 96, gap: tokens.spacing.xs }}>
      <Text color="mutedForeground">{label}</Text>
      <Text role="title" weight="semibold">
        {value}
      </Text>
    </Card>
  );
}

/** First load, before there is any grid: the same KPI tiles, toolbar, filter chips and cow cards, as placeholders. */
function FeedSkeleton({ stacked }: { stacked: boolean }) {
  const { tokens, colors } = useTheme();
  const box = { borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.lg, padding: tokens.spacing.sm, gap: tokens.spacing.sm };
  return (
    <View style={{ flex: 1, backgroundColor: colors.card, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs }}>
      <SkeletonGroup testID="feed-loading">
        <View style={{ gap: tokens.spacing.sm }}>
          <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.spacing.sm }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[box, stacked ? null : { flex: 1 }]}>
                <SkeletonBlock width="70%" height={12} />
                <SkeletonBlock width="40%" height={20} />
              </View>
            ))}
          </View>
          <SkeletonBlock height={tokens.touchTarget.min} radius={tokens.radius.md} />
          <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
            {[0, 1, 2].map((i) => (
              <SkeletonBlock key={i} width={72} height={32} radius={tokens.radius.full} />
            ))}
          </View>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={box}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                <SkeletonBlock width={44} height={44} radius={tokens.radius.full} />
                <View style={{ flex: 1, gap: tokens.spacing.sm }}>
                  <SkeletonBlock width="60%" height={14} />
                  <SkeletonBlock width="40%" height={12} />
                </View>
                <SkeletonBlock width={40} height={24} />
              </View>
              <SkeletonBlock height={12} />
            </View>
          ))}
        </View>
      </SkeletonGroup>
    </View>
  );
}

interface CowCardProps {
  cow: FeedCow;
  planName: string | null;
  total: number;
  ticked: boolean;
  disabled: boolean;
  onToggleTick: () => void;
  onOpen: () => void;
  onOpenNutrition: () => void;
}

/** A summary: avatar, name, tag, plan, the total kg and the vital nutrient meters. The feed lines live in the configuration sheet. */
function CowCard({ cow, planName, total, ticked, disabled, onToggleTick, onOpen, onOpenNutrition }: CowCardProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const title = cow.name ?? cow.tag_number;
  const initial = (cow.name ?? cow.tag_number).trim().charAt(0).toUpperCase();

  return (
    <Card
      testID={`feed-cow-${cow.cattle_id}`}
      style={{ padding: tokens.spacing.sm, borderColor: ticked ? colors.primary : colors.border }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
        <Checkbox
          checked={ticked}
          label={t('feed.selectAnimal', { name: `${cow.tag_number}${cow.name ? ` · ${cow.name}` : ''}` })}
          onPress={onToggleTick}
          testID={`feed-tick-${cow.cattle_id}`}
        />
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('feed.configureFor', { name: title })}
          pressedStyle="overlay"
          onPress={onOpen}
          disabled={disabled}
          testID={`feed-open-${cow.cattle_id}`}
          style={{ flex: 1, minHeight: 56, borderRadius: tokens.radius.md, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}
        >
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: tokens.radius.full,
              backgroundColor: colors.muted,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text role="title" weight="semibold">
              {initial}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <Text role="label" weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>
                {title}
              </Text>
            </View>
            {cow.name ? (
              <Text role="caption" color="mutedForeground" numberOfLines={1}>
                {cow.tag_number}
              </Text>
            ) : null}
            <Text role="caption" color={planName ? 'foreground' : 'mutedForeground'} numberOfLines={1} testID={`feed-plan-${cow.cattle_id}`}>
              {planName ? t('feed.onPlan', { plan: planName }) : t('feed.noPlanLabel')}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text role="title" weight="semibold" color={total > 0 ? 'foreground' : 'mutedForeground'} testID={`feed-total-${cow.cattle_id}`}>
              {format.number(total, { fractionDigits: 1 })}
            </Text>
            <Text role="caption" color="mutedForeground">
              {t('feed.kgUnit')}
            </Text>
          </View>
          <Glyph name="chevronRight" size={16} color="mutedForeground" />
        </PressableSurface>
      </View>
      {/* Vital nutrient meters (what is left today) and the icon that opens every nutrient. */}
      <View style={{ paddingTop: tokens.spacing.xs }}>
        <NutrientStrip cow={cow} name={title} onOpen={onOpenNutrition} disabled={disabled} />
      </View>
    </Card>
  );
}

function planNameOf(f: Feed, cattleId: string): string | null {
  return f.planNames[cattleId] ?? null;
}

export function FeedScreen({ today }: FeedScreenProps) {
  const { t } = useLocale();
  const { tokens, colors } = useTheme();
  const format = useFormat();
  const f = useFeedScreen(today);
  const searchState = useToolbarSearch(f.search);
  const [configFor, setConfigFor] = useState<string | null>(null);
  const [nutritionFor, setNutritionFor] = useState<string | null>(null);
  const [pickDate, setPickDate] = useState(false);
  // Hooks stay above the early returns below: a hook after them changes the hook count between renders.
  const { fontScale } = useWindowDimensions();

  if (f.load === 'error' && !f.grid) {
    return <ErrorState title={t('feed.loadFailedTitle')} onRetry={f.retry} testID="feed-error" />;
  }
  if (f.load === 'loading' && !f.grid) {
    return <FeedSkeleton stacked={fontScale >= 1.3} />;
  }

  const blockedReason = !f.canConfirm ? t('feed.noConfirmPermission') : f.offline ? t('feed.offlineReason') : null;
  const saveDisabled = blockedReason !== null || f.savableCount === 0 || f.submitting;
  // Select all skips animals already fed today (a bulk save must never double their day).
  // "Select all" covers every listed animal (fed or partly fed too), within the current search and filter.
  const listedIds = f.visibleCows.map((c) => c.cattle_id);
  const allTicked = listedIds.length > 0 && listedIds.every((id) => f.selected.has(id));
  const stacked = fontScale >= 1.3;
  const configCow = configFor ? (f.cows.find((c) => c.cattle_id === configFor) ?? null) : null;
  const nutritionCow = nutritionFor ? (f.cows.find((c) => c.cattle_id === nutritionFor) ?? null) : null;

  // Layout (like the Animal list): the KPI row scrolls away; search + date, the filter chips and Select all are one sticky
  // section header that stays pinned, with a soft fog under it so cards fade out beneath instead of cutting off.
  const kpis = (
    <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.spacing.sm, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
      <StatTile label={t('feed.statsAnimals')} value={format.number(f.cows.length)} testID="feed-stat-animals" wide={stacked} />
      <StatTile label={t('feed.statsFed')} value={format.number(f.fedCount)} testID="feed-stat-fed" wide={stacked} />
      <StatTile label={t('feed.statsPending')} value={format.number(f.pendingCount)} testID="feed-stat-pending" wide={stacked} />
    </View>
  );

  const controls = (
    <View style={{ backgroundColor: colors.card, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm, gap: tokens.spacing.sm, zIndex: 1 }}>
      <ListToolbar
        search={{
          state: searchState,
          value: f.search,
          onChange: f.setSearch,
          onClear: () => f.setSearch(''),
          placeholder: t('feed.search'),
          label: t('feed.search'),
          testID: 'feed-search',
        }}
        trailing={
          <DatePill
        label={format.dateSafe(new Date(`${f.date}T00:00:00`))}
        accessibilityLabel={`${t('feed.pickDate')}: ${f.date}`}
        onPress={() => setPickDate(true)}
        testID="feed-date-button"
      />
        }
      />

      <FilterChips
        accessibilityLabel={t('feed.filter')}
        selected={f.filter}
        onSelect={f.setFilter}
        options={[
          { key: 'all', label: t('feed.filterAll'), count: format.number(f.cows.length), testID: 'feed-filter-all' },
          { key: 'pending', label: t('feed.filterPending'), count: format.number(f.pendingCount), testID: 'feed-filter-pending' },
          { key: 'fed', label: t('feed.filterFed'), count: format.number(f.fedCount), testID: 'feed-filter-fed' },
        ]}
      />

      <PressableSurface
        accessibilityRole="checkbox"
        accessibilityLabel={t('feed.selectAll')}
        accessibilityState={{ checked: allTicked }}
        pressedStyle="overlay"
        onPress={() => f.setSelectedMany(listedIds, !allTicked)}
        disabled={listedIds.length === 0}
        testID="feed-select-all"
        style={{
          minHeight: tokens.touchTarget.min,
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          paddingVertical: tokens.spacing.xs,
          paddingHorizontal: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
        }}
      >
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: tokens.radius.sm,
            borderWidth: 2,
            borderColor: allTicked ? colors.primary : colors.inputBorder,
            backgroundColor: allTicked ? colors.primary : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {allTicked ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
        </View>
        {/* At large text the count goes under the label: side by side they squeeze the label until a Bangla word breaks. */}
        <View style={{ flex: 1, minWidth: 0, flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: tokens.spacing.xs }}>
          <Text role="label" weight="semibold" style={{ flexShrink: 1, flexGrow: stacked ? 0 : 1 }}>
            {allTicked ? t('feed.clearSelection') : t('feed.selectAll')}
          </Text>
          <Text color="mutedForeground" testID="feed-selected-of">
            {t('feed.selectedOf', { count: format.number(f.tickedCount), total: format.number(f.cows.length) })}
          </Text>
        </View>
      </PressableSurface>

      {/* Soft fog under the pinned controls (ADR-007: a gradient, never a drop shadow). */}
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -16, left: 0, right: 0, height: 16 }}>
        <Svg width="100%" height={16}>
          <Defs>
            <LinearGradient id="feedStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={16} fill="url(#feedStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="feed-screen">
      {f.cows.length === 0 ? (
        <View style={{ paddingHorizontal: tokens.spacing.md }}>
          {kpis}
          <EmptyState title={t('feed.emptyTitle')} description={t('feed.emptyDesc')} testID="feed-empty" />
        </View>
      ) : (
        <SectionList
          sections={[{ key: 'cows', data: f.visibleCows }]}
          ListHeaderComponent={<View style={{ paddingHorizontal: tokens.spacing.md }}>{kpis}</View>}
          renderSectionHeader={() => <View style={{ paddingHorizontal: tokens.spacing.md, backgroundColor: colors.card }}>{controls}</View>}
          stickySectionHeadersEnabled
          SectionSeparatorComponent={() => <View style={{ height: tokens.spacing.sm }} />}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(c) => c.cattle_id}
          initialNumToRender={10}
          windowSize={7}
          extraData={[f.linesByCow, f.planNames, f.selected]}
          contentContainerStyle={{ paddingBottom: tokens.spacing.md }}
          ItemSeparatorComponent={() => <View style={{ height: tokens.spacing.sm }} />}
          renderSectionFooter={({ section }) =>
            section.data.length === 0 ? (
              <Text color="mutedForeground" testID="feed-no-match" style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.md }}>
                {t('feed.noMatch')}
              </Text>
            ) : null
          }
          renderItem={({ item }) => (
            <View style={{ paddingHorizontal: tokens.spacing.md }}>
              <CowCard
                cow={item}
                planName={planNameOf(f, item.cattle_id)}
                total={totalKg(f.linesByCow[item.cattle_id] ?? [])}
                ticked={f.selected.has(item.cattle_id)}
                disabled={f.submitting}
                onToggleTick={() => f.toggleSelected(item.cattle_id)}
                onOpen={() => setConfigFor(item.cattle_id)}
                onOpenNutrition={() => setNutritionFor(item.cattle_id)}
              />
            </View>
          )}
        />
      )}

      {f.cows.length > 0 ? (
        <View
          style={{
            padding: tokens.spacing.md,
            gap: tokens.spacing.xs,
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          {f.savedMessage ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <View style={{ flex: 1 }}>
                <StatusBadge tone="success" label={f.savedMessage} testID="feed-saved" />
              </View>
              <IconButton
                testID="feed-saved-close"
                icon="close"
                variant="ghost"
                accessibilityLabel={t('toast.dismiss')}
                onPress={f.dismissSaved}
              />
            </View>
          ) : null}
          {f.failure ? (
            <View accessibilityLiveRegion="assertive" style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
              <View style={{ flex: 1 }}>
                <StatusBadge tone="destructive" label={f.failure} testID="feed-failure" />
              </View>
              <IconButton
                testID="feed-failure-close"
                icon="close"
                variant="ghost"
                accessibilityLabel={t('toast.dismiss')}
                onPress={f.dismissFailure}
              />
            </View>
          ) : null}
          {blockedReason ? (
            <Text color="mutedForeground" testID="feed-blocked-reason">
              {blockedReason}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <Text weight="semibold" testID="feed-summary-count">
              {t('feed.selectedSummary', { count: format.number(f.tickedCount) })}
            </Text>
            <Text weight="semibold" testID="feed-summary-kg">
              {t('feed.total', { kg: format.number(f.selectedTotalKg, { fractionDigits: 1 }) })}
            </Text>
          </View>
          <Button
            label={f.submitting ? t('feed.confirming') : t('feed.saveDaily')}
            onPress={() => void f.confirm()}
            disabled={saveDisabled}
            loading={f.submitting}
            fullWidth
            testID="feed-confirm"
          />
        </View>
      ) : null}

      <FeedConfigSheet cow={configCow} f={f} onClose={() => setConfigFor(null)} />
      <FeedNutritionSheet cow={nutritionCow} date={f.date} onClose={() => setNutritionFor(null)} />
      <DatePickerSheet
        visible={pickDate}
        mode="single"
        onClose={() => setPickDate(false)}
        value={f.date}
        maxDate={today}
        title={t('feed.pickDate')}
        days={f.calendarDays}
        statusLabels={{ missing: t('feed.dayNotFed') }}
        onMonthChange={f.loadCalendar}
        onConfirmSingle={(d) => {
          if (d) f.setDate(d);
          setPickDate(false);
        }}
      />
    </View>
  );
}
