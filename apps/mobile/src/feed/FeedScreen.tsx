/**
 * Feeding screen (WP11 / T3, redesigned T-20261216-galib-04), online-only. One list of animals. Each animal opens to her
 * own feed lines: a feed plan only pre-fills them (tag "Plan"), and anything can be changed, removed or added (tag
 * "Extra"), so an animal can be fed with a plan, without one, or both. One bar saves the day for every ticked animal.
 * The server owns nutrients, cost and stock; this screen shows what it returns. Offline: Save is disabled with a reason.
 */
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/index.ts';
import { Text } from '../components/primitives/Text.tsx';
import { CalendarIcon } from '../cattle/CattleIcons.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { isConfirmedToday, isValidDay, totalKg, type FeedCow } from './feed-model.ts';
import { FeedConfigSheet } from './FeedConfigSheet.tsx';
import { useFeedScreen } from './useFeedScreen.ts';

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

function StatTile({ label, value, testID }: { label: string; value: string; testID: string }) {
  const { tokens } = useTheme();
  return (
    <Card testID={testID} style={{ flexGrow: 1, flexBasis: 96, gap: tokens.spacing.xs }}>
      <Text color="mutedForeground">{label}</Text>
      <Text role="title" weight="semibold">
        {value}
      </Text>
    </Card>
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
}

/** A fixed-height summary: avatar, name, tag, plan and the total kg. The feed lines live in the configuration sheet. */
function CowCard({ cow, planName, total, ticked, disabled, onToggleTick, onOpen }: CowCardProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const fed = isConfirmedToday(cow);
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
          style={{ flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}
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
              {fed ? <StatusBadge tone="success" label={t('feed.fedBadge')} testID={`feed-fed-${cow.cattle_id}`} /> : null}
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
  const [configFor, setConfigFor] = useState<string | null>(null);
  const [pickDate, setPickDate] = useState(false);
  const [dateDraft, setDateDraft] = useState(f.date);

  useEffect(() => setDateDraft(f.date), [f.date]);

  if (f.load === 'error' && !f.grid) {
    return <ErrorState title={t('feed.loadFailedTitle')} onRetry={f.retry} testID="feed-error" />;
  }
  if (f.load === 'loading' && !f.grid) {
    return <Text style={{ padding: tokens.spacing.lg }}>{t('common.loading')}</Text>;
  }

  const blockedReason = !f.canConfirm ? t('feed.noConfirmPermission') : f.offline ? t('feed.offlineReason') : null;
  const saveDisabled = blockedReason !== null || f.savableCount === 0 || f.submitting;
  // Select all skips animals already fed today (a bulk save must never double their day).
  const unfedVisible = f.visibleCows.filter((c) => !isConfirmedToday(c)).map((c) => c.cattle_id);
  const allTicked = unfedVisible.length > 0 && unfedVisible.every((id) => f.selected.has(id));
  const configCow = configFor ? (f.cows.find((c) => c.cattle_id === configFor) ?? null) : null;

  // The header scrolls with the list: with the stats, filters and search it would otherwise leave no room for the cards.
  const header = (
    <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
      {/* Same field as Date of Birth in Add Animal: text field with the calendar as its trailing action. */}
      <TextField
        label={t('feed.date')}
        value={dateDraft}
        onChangeText={(v) => {
          setDateDraft(v);
          if (isValidDay(v)) f.setDate(v);
        }}
        onBlur={() => setDateDraft(f.date)}
        placeholder={t('feed.datePlaceholder')}
        keyboardType="numbers-and-punctuation"
        trailingAction={{
          icon: <CalendarIcon size={18} color={colors.primary} />,
          onPress: () => setPickDate(true),
          accessibilityLabel: t('feed.pickDate'),
          testID: 'feed-date-button',
        }}
        testID="feed-date-input"
      />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
        <StatTile label={t('feed.statsAnimals')} value={format.number(f.cows.length)} testID="feed-stat-animals" />
        <StatTile label={t('feed.statsFed')} value={format.number(f.fedCount)} testID="feed-stat-fed" />
        <StatTile label={t('feed.statsPending')} value={format.number(f.pendingCount)} testID="feed-stat-pending" />
      </View>

      <ChipGroup accessibilityLabel={t('feed.filter')}>
        <Chip label={t('feed.filterAll')} selected={f.filter === 'all'} onPress={() => f.setFilter('all')} testID="feed-filter-all" />
        <Chip
          label={t('feed.filterPending')}
          selected={f.filter === 'pending'}
          onPress={() => f.setFilter('pending')}
          testID="feed-filter-pending"
        />
        <Chip label={t('feed.filterFed')} selected={f.filter === 'fed'} onPress={() => f.setFilter('fed')} testID="feed-filter-fed" />
      </ChipGroup>

      <TextField label={t('feed.search')} value={f.search} onChangeText={f.setSearch} autoCapitalize="none" />

      <PressableSurface
        accessibilityRole="checkbox"
        accessibilityLabel={t('feed.selectAll')}
        accessibilityState={{ checked: allTicked }}
        pressedStyle="overlay"
        onPress={() => f.setSelectedMany(unfedVisible, !allTicked)}
        disabled={unfedVisible.length === 0}
        testID="feed-select-all"
        style={{
          minHeight: tokens.touchTarget.min,
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          paddingHorizontal: tokens.spacing.xs,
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
        <Text role="label" weight="semibold" style={{ flex: 1 }}>
          {allTicked ? t('feed.clearSelection') : t('feed.selectAll')}
        </Text>
        <Text color="mutedForeground" testID="feed-selected-of">
          {t('feed.selectedOf', { count: format.number(f.tickedCount), total: format.number(f.cows.length) })}
        </Text>
      </PressableSurface>

      {f.savedMessage ? <StatusBadge tone="success" label={f.savedMessage} testID="feed-saved" /> : null}
      {f.failure ? <StatusBadge tone="destructive" label={f.failure} testID="feed-failure" /> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }} testID="feed-screen">
      {f.cows.length === 0 ? (
        <>
          {header}
          <EmptyState title={t('feed.emptyTitle')} description={t('feed.emptyDesc')} testID="feed-empty" />
        </>
      ) : (
        <FlatList
          data={f.visibleCows}
          ListHeaderComponent={header}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(c) => c.cattle_id}
          initialNumToRender={10}
          windowSize={7}
          extraData={[f.linesByCow, f.planNames, f.selected]}
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}
          ListEmptyComponent={
            <Text color="mutedForeground" testID="feed-no-match">
              {t('feed.noMatch')}
            </Text>
          }
          renderItem={({ item }) => (
            <CowCard
              cow={item}
              planName={planNameOf(f, item.cattle_id)}
              total={totalKg(f.linesByCow[item.cattle_id] ?? [])}
              ticked={f.selected.has(item.cattle_id)}
              disabled={f.submitting}
              onToggleTick={() => f.toggleSelected(item.cattle_id)}
              onOpen={() => setConfigFor(item.cattle_id)}
            />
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
      <DatePickerSheet
        visible={pickDate}
        onClose={() => setPickDate(false)}
        value={f.date}
        maxDate={today}
        title={t('feed.pickDate')}
        onConfirmSingle={(d) => {
          if (d) f.setDate(d);
          setPickDate(false);
        }}
      />
    </View>
  );
}
