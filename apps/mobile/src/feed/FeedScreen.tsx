/**
 * Feeding screen (WP11 / T3, redesigned T-20261216-galib-04), online-only. One list of animals. Each animal opens to her
 * own feed lines: a feed plan only pre-fills them (tag "Plan"), and anything can be changed, removed or added (tag
 * "Extra"), so an animal can be fed with a plan, without one, or both. One bar saves the day for every ticked animal.
 * The server owns nutrients, cost and stock; this screen shows what it returns. Offline: Save is disabled with a reason.
 */
import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/index.ts';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  MAX_LINE_KG,
  fitTone,
  isConfirmedToday,
  sectionOfCow,
  totalKg,
  type FeedCow,
  type FeedGrid,
  type FeedLine,
  type PlanOption,
  type SourceOption,
} from './feed-model.ts';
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

interface LineRowProps {
  line: FeedLine;
  hasPlan: boolean;
  disabled: boolean;
  onKg: (kg: number | null) => void;
  onRemove: () => void;
}

function LineRow({ line, hasPlan, disabled, onKg, onRemove }: LineRowProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const noBatch = line.source === null;
  return (
    <View style={{ gap: tokens.spacing.xs }} testID={`feed-line-${line.key}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm, flexWrap: 'wrap' }}>
          <Text role="label" weight="semibold" style={{ flexShrink: 1 }}>
            {line.name}
          </Text>
          {hasPlan ? (
            <StatusBadge tone={line.planLineId ? 'success' : 'info'} label={line.planLineId ? t('feed.tagPlan') : t('feed.tagExtra')} />
          ) : null}
        </View>
        <Button
          label={t('feed.removeShort')}
          variant="ghost"
          size="md"
          onPress={onRemove}
          disabled={disabled}
          testID={`feed-remove-${line.key}`}
        />
      </View>
      {noBatch ? (
        <StatusBadge tone="warning" label={t('feed.noBatch')} />
      ) : (
        <StepperField
          label={t('feed.kgFor', { name: line.name })}
          value={line.kg}
          onChange={onKg}
          step={0.5}
          min={0}
          max={MAX_LINE_KG}
          decimals={1}
          unit="kg"
          disabled={disabled}
          testID={`feed-kg-${line.key}`}
        />
      )}
    </View>
  );
}

interface CowCardProps {
  cow: FeedCow;
  planName: string | null;
  lines: FeedLine[];
  ticked: boolean;
  expanded: boolean;
  refusal: number | null;
  disabled: boolean;
  onToggleTick: () => void;
  onToggleOpen: () => void;
  onKg: (key: string, kg: number | null) => void;
  onRemove: (key: string) => void;
  onAdd: () => void;
  onRefusal: (kg: number | null) => void;
}

function CowCard({
  cow,
  planName,
  lines,
  ticked,
  expanded,
  refusal,
  disabled,
  onToggleTick,
  onToggleOpen,
  onKg,
  onRemove,
  onAdd,
  onRefusal,
}: CowCardProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const fed = isConfirmedToday(cow);
  const total = totalKg(lines);
  const title = cow.name ? `${cow.tag_number} · ${cow.name}` : cow.tag_number;
  const hasPlan = lines.some((l) => l.planLineId);

  return (
    <Card
      testID={`feed-cow-${cow.cattle_id}`}
      style={{ gap: tokens.spacing.sm, borderColor: ticked ? colors.primary : colors.border }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.xs }}>
        <Checkbox
          checked={ticked}
          label={t('feed.selectAnimal', { name: title })}
          onPress={onToggleTick}
          testID={`feed-tick-${cow.cattle_id}`}
        />
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ expanded }}
          pressedStyle="overlay"
          onPress={onToggleOpen}
          testID={`feed-open-${cow.cattle_id}`}
          style={{ flex: 1, minHeight: tokens.touchTarget.min, justifyContent: 'center', gap: tokens.spacing.xs }}
        >
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.xs }}>
            <Text role="label" weight="semibold" style={{ flexShrink: 1 }}>
              {title}
            </Text>
            {fed ? (
              <StatusBadge tone="success" label={t('feed.fedBadge')} testID={`feed-fed-${cow.cattle_id}`} />
            ) : cow.fit ? (
              <StatusBadge tone={fitTone(cow.fit.severity)} label={t(`feed.fit.${cow.fit.severity}`)} />
            ) : null}
          </View>
          <Text color="mutedForeground">
            {planName ? t('feed.onPlan', { plan: planName }) : t('feed.noPlanLabel')}
            {' · '}
            {t('feed.total', { kg: format.number(total, { fractionDigits: 1 }) })}
          </Text>
          {fed ? (
            <Text color="success">
              {t('feed.fedToday', { kg: format.number(cow.confirmed_offered_kg ?? 0, { fractionDigits: 2 }) })}
            </Text>
          ) : null}
        </PressableSurface>
      </View>

      {cow.program_conflict ? <StatusBadge tone="warning" label={t('feed.programConflict')} /> : null}

      {!expanded ? (
        <View style={{ gap: tokens.spacing.xs }} testID={`feed-summary-${cow.cattle_id}`}>
          {lines.length === 0 ? <Text color="mutedForeground">{t('feed.noLinesShort')}</Text> : null}
          {lines.map((line) => (
            <View key={line.key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
              <Text style={{ flexShrink: 1 }}>
                {line.name}
                {hasPlan ? ` · ${line.planLineId ? t('feed.tagPlan') : t('feed.tagExtra')}` : ''}
              </Text>
              <Text weight="semibold">{t('feed.kgValue', { kg: format.number(line.source ? line.kg : 0, { fractionDigits: 1 }) })}</Text>
            </View>
          ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }}>
            <Button
              label={t('feed.editFeed')}
              variant="secondary"
              size="md"
              onPress={onToggleOpen}
              disabled={disabled}
              testID={`feed-edit-${cow.cattle_id}`}
            />
            <Button
              label={t('feed.addFeed')}
              variant="secondary"
              size="md"
              leadingIcon="plus"
              onPress={onAdd}
              disabled={disabled}
              testID={`feed-add-${cow.cattle_id}`}
            />
          </View>
        </View>
      ) : null}

      {expanded ? (
        <View style={{ gap: tokens.spacing.md }} testID={`feed-body-${cow.cattle_id}`}>
          {lines.length === 0 ? <Text color="mutedForeground">{t('feed.noLines')}</Text> : null}
          {lines.map((line) => (
            <LineRow
              key={line.key}
              line={line}
              hasPlan={hasPlan}
              disabled={disabled}
              onKg={(kg) => onKg(line.key, kg)}
              onRemove={() => onRemove(line.key)}
            />
          ))}
          <Button
            label={t('feed.addFeed')}
            variant="secondary"
            leadingIcon="plus"
            onPress={onAdd}
            disabled={disabled}
            testID={`feed-add-${cow.cattle_id}`}
          />
          <Button label={t('feed.doneEditing')} variant="ghost" onPress={onToggleOpen} testID={`feed-done-${cow.cattle_id}`} />
          {total > 0 ? (
            <StepperField
              label={t('feed.refusal')}
              hint={t('feed.refusalHint')}
              value={refusal}
              onChange={onRefusal}
              step={0.5}
              min={0}
              max={total}
              decimals={1}
              unit="kg"
              disabled={disabled}
              testID={`feed-refusal-${cow.cattle_id}`}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

interface AddSheetProps {
  cow: FeedCow | null;
  f: Feed;
  onClose: () => void;
}

/** Plans (templates) and single feed items, side by side: pick either, or both one after the other. */
function AddFeedSheet({ cow, f, onClose }: AddSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const have = new Set((cow ? (f.linesByCow[cow.cattle_id] ?? []) : []).flatMap((l) => (l.source ? [l.source.itemId] : [])));

  const pickItem = (s: SourceOption) => {
    if (cow) f.addSource(cow.cattle_id, s);
    onClose();
  };
  const pickPlan = (p: PlanOption) => {
    if (cow) f.applyPlan(cow.cattle_id, p);
    onClose();
  };

  return (
    <SheetModal visible={cow !== null} onRequestClose={onClose} testID="feed-add-sheet">
      <SheetTitle>{t('feed.addSheetTitle', { animal: cow ? (cow.name ?? cow.tag_number) : '' })}</SheetTitle>
      {f.sourcesState === 'error' ? (
        <View style={{ gap: tokens.spacing.sm }}>
          <Text color="destructive">{t('feed.sourcesFailed')}</Text>
          <Button label={t('common.retry')} variant="secondary" onPress={f.retrySources} testID="feed-sources-retry" />
        </View>
      ) : f.sourcesState !== 'ready' ? (
        <Text color="mutedForeground">{t('common.loading')}</Text>
      ) : (
        <View style={{ gap: tokens.spacing.md }}>
          {f.plans.length > 0 ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <Text role="label" weight="semibold">
                {t('feed.plansHeading')}
              </Text>
              {f.plans.map((p) => (
                <PressableSurface
                  key={p.id}
                  accessibilityRole="button"
                  accessibilityLabel={p.name}
                  pressedStyle="overlay"
                  onPress={() => pickPlan(p)}
                  disabled={p.lines.length === 0}
                  testID={`feed-plan-${p.id}`}
                  style={{ minHeight: tokens.touchTarget.min, justifyContent: 'center' }}
                >
                  <Text weight="semibold">{p.name}</Text>
                  <Text color="mutedForeground">
                    {t('feed.planSummary', { count: format.number(p.lines.length) })}
                    {p.skippedLines > 0 ? ` · ${t('feed.planSkipped', { count: format.number(p.skippedLines) })}` : ''}
                  </Text>
                </PressableSurface>
              ))}
            </View>
          ) : null}
          <View style={{ gap: tokens.spacing.xs }}>
            <Text role="label" weight="semibold">
              {t('feed.itemsHeading')}
            </Text>
            {f.sources.length === 0 ? <Text color="mutedForeground">{t('feed.noItems')}</Text> : null}
            {f.sources.map((s) => (
              <PressableSurface
                key={s.id}
                accessibilityRole="button"
                accessibilityLabel={s.name}
                pressedStyle="overlay"
                onPress={() => pickItem(s)}
                disabled={have.has(s.id)}
                testID={`feed-item-${s.id}`}
                style={{ minHeight: tokens.touchTarget.min, justifyContent: 'center' }}
              >
                <Text weight="semibold">{s.name}</Text>
                <Text color="mutedForeground">
                  {have.has(s.id)
                    ? t('feed.alreadyAdded')
                    : s.stockKg !== null
                      ? t('feed.stockKg', { kg: format.number(s.stockKg, { fractionDigits: 1 }) })
                      : ''}
                </Text>
              </PressableSurface>
            ))}
          </View>
        </View>
      )}
    </SheetModal>
  );
}

function planNameOf(grid: FeedGrid | null, cattleId: string): string | null {
  return grid ? (sectionOfCow(grid, cattleId)?.plan_name ?? null) : null;
}

export function FeedScreen({ today }: FeedScreenProps) {
  const { t } = useLocale();
  const { tokens, colors } = useTheme();
  const format = useFormat();
  const f = useFeedScreen(today);
  const [addFor, setAddFor] = useState<string | null>(null);
  const [pickDate, setPickDate] = useState(false);

  const dayLabel = useMemo(() => format.date(new Date(`${f.date}T12:00:00+06:00`), 'long'), [format, f.date]);

  if (f.load === 'error' && !f.grid) {
    return <ErrorState title={t('feed.loadFailedTitle')} onRetry={f.retry} testID="feed-error" />;
  }
  if (f.load === 'loading' && !f.grid) {
    return <Text style={{ padding: tokens.spacing.lg }}>{t('common.loading')}</Text>;
  }

  const blockedReason = !f.canConfirm ? t('feed.noConfirmPermission') : f.offline ? t('feed.offlineReason') : null;
  const saveDisabled = blockedReason !== null || f.savableCount === 0 || f.submitting;
  const addCow = addFor ? (f.cows.find((c) => c.cattle_id === addFor) ?? null) : null;

  // The header scrolls with the list: with the stats, filters and search it would otherwise leave no room for the cards.
  const header = (
    <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={`${t('feed.pickDate')}: ${dayLabel}`}
        pressedStyle="overlay"
        onPress={() => setPickDate(true)}
        testID="feed-date-button"
        style={{
          minHeight: tokens.touchTarget.min,
          borderWidth: 1,
          borderColor: colors.inputBorder,
          borderRadius: tokens.radius.md,
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.sm,
          justifyContent: 'center',
          gap: tokens.spacing.xs,
        }}
      >
        <Text color="mutedForeground">{f.isToday ? t('feed.today') : t('feed.pickDate')}</Text>
        <Text role="label" weight="semibold" testID="feed-day-label">
          {dayLabel}
        </Text>
      </PressableSurface>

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
          extraData={f.linesByCow}
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}
          ListEmptyComponent={
            <Text color="mutedForeground" testID="feed-no-match">
              {t('feed.noMatch')}
            </Text>
          }
          renderItem={({ item }) => (
            <CowCard
              cow={item}
              planName={planNameOf(f.grid, item.cattle_id)}
              lines={f.linesByCow[item.cattle_id] ?? []}
              ticked={f.selected.has(item.cattle_id)}
              expanded={f.expandedId === item.cattle_id}
              refusal={f.refusals[item.cattle_id] ?? null}
              disabled={f.submitting}
              onToggleTick={() => f.toggleSelected(item.cattle_id)}
              onToggleOpen={() => f.setExpandedId(f.expandedId === item.cattle_id ? null : item.cattle_id)}
              onKg={(key, kg) => f.changeKg(item.cattle_id, key, kg)}
              onRemove={(key) => f.dropLine(item.cattle_id, key)}
              onAdd={() => setAddFor(item.cattle_id)}
              onRefusal={(kg) => f.setRefusal(item.cattle_id, kg)}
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

      <AddFeedSheet cow={addCow} f={f} onClose={() => setAddFor(null)} />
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
