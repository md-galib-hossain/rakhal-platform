/**
 * Feed grid screen (WP11 / T3), online-only. One feeding program at a time (chips), one card per animal, one primary
 * button: "Confirm as planned (n)". The server owns every nutrient, cost and stock figure; this screen shows them.
 * No horizontal-scroll table: cards in a vertical list. Offline: the button is disabled with a reason (ADR-006 section 2).
 */
import { useMemo } from 'react';
import { FlatList, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { fitTone, isConfirmedToday, lowStockLines, plannedKg, type FeedCow, type FeedSection } from './feed-model.ts';
import { useFeedScreen } from './useFeedScreen.ts';

export interface FeedScreenProps {
  /** Farm day `YYYY-MM-DD` the screen opens on (injected so tests are deterministic). */
  today: string;
}

interface CowCardProps {
  cow: FeedCow;
  section: FeedSection;
  refusal: number | null;
  disabled: boolean;
  onRefusal: (kg: number | null) => void;
}

function CowCard({ cow, section, refusal, disabled, onRefusal }: CowCardProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const planned = plannedKg(section, cow);
  const fed = isConfirmedToday(cow);

  return (
    <Card testID={`feed-cow-${cow.cattle_id}`} style={{ gap: tokens.spacing.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: tokens.spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Text role="label" weight="semibold">
            {cow.tag_number}
          </Text>
          {cow.name ? <Text color="mutedForeground">{cow.name}</Text> : null}
        </View>
        {fed ? (
          <StatusBadge tone="success" label={t('feed.fedBadge')} testID={`feed-fed-${cow.cattle_id}`} />
        ) : cow.fit ? (
          <StatusBadge tone={fitTone(cow.fit.severity)} label={t(`feed.fit.${cow.fit.severity}`)} />
        ) : null}
      </View>
      <Text color="mutedForeground">
        {fed
          ? t('feed.fedToday', { kg: format.number(cow.confirmed_offered_kg ?? 0, { fractionDigits: 2 }) })
          : planned > 0
            ? t('feed.planned', { kg: format.number(planned, { fractionDigits: 2 }) })
            : t('feed.noPlan')}
      </Text>
      {cow.program_conflict ? <StatusBadge tone="warning" label={t('feed.programConflict')} /> : null}
      {!fed && planned > 0 ? (
        <StepperField
          label={t('feed.refusal')}
          hint={t('feed.refusalHint')}
          value={refusal}
          onChange={onRefusal}
          step={0.5}
          min={0}
          max={planned}
          decimals={1}
          unit="kg"
          disabled={disabled}
          testID={`feed-refusal-${cow.cattle_id}`}
        />
      ) : null}
    </Card>
  );
}

export function FeedScreen({ today }: FeedScreenProps) {
  const { t } = useLocale();
  const { tokens, colors } = useTheme();
  const format = useFormat();
  const f = useFeedScreen(today);

  const dayLabel = useMemo(() => format.date(new Date(`${f.date}T12:00:00+06:00`), 'long'), [format, f.date]);
  const low = f.section ? lowStockLines(f.section) : [];

  if (f.load === 'error' && !f.grid) {
    return <ErrorState title={t('feed.loadFailedTitle')} onRetry={f.retry} testID="feed-error" />;
  }
  if (f.load === 'loading' && !f.grid) {
    return <Text style={{ padding: tokens.spacing.lg }}>{t('common.loading')}</Text>;
  }

  const sections = f.grid?.sections ?? [];
  const blockedReason = !f.canConfirm ? t('feed.noConfirmPermission') : f.offline ? t('feed.offlineReason') : null;
  const confirmDisabled = blockedReason !== null || f.pendingCount === 0 || f.submitting;

  // The header (day nav, program chips, search, banners) is the list's header, not a sibling of it: with many
  // programs the chips alone fill the screen, and a fixed header left the cards and Confirm bar unreachable.
  const header = (
      <View style={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <Button label={t('feed.prevDay')} variant="secondary" size="md" onPress={f.goPrev} testID="feed-prev-day" />
          <Text role="label" weight="semibold" testID="feed-day-label" style={{ flexShrink: 1, textAlign: 'center' }}>
            {f.isToday ? `${t('feed.today')} · ${dayLabel}` : dayLabel}
          </Text>
          <Button
            label={t('feed.nextDay')}
            variant="secondary"
            size="md"
            disabled={f.isToday}
            onPress={f.goNext}
            testID="feed-next-day"
          />
        </View>

        {sections.length > 0 ? (
          <ChipGroup accessibilityLabel={t('feed.programs')}>
            {sections.map((s) => (
              <Chip
                key={s.id}
                label={s.plan_name}
                selected={s.id === f.sectionId}
                onPress={() => f.setSectionId(s.id)}
                testID={`feed-section-${s.id}`}
              />
            ))}
          </ChipGroup>
        ) : null}

        {f.section ? (
          <TextField label={t('feed.search')} value={f.search} onChangeText={f.setSearch} autoCapitalize="none" />
        ) : null}

        {low.length > 0 ? (
          <StatusBadge
            tone="warning"
            label={t('feed.lowStock', { names: low.map((l) => l.name).join(', ') })}
            testID="feed-low-stock"
          />
        ) : null}
        {f.savedMessage ? <StatusBadge tone="success" label={f.savedMessage} testID="feed-saved" /> : null}
        {f.failure ? <StatusBadge tone="destructive" label={f.failure} testID="feed-failure" /> : null}
      </View>
  );

  return (
    <View style={{ flex: 1 }} testID="feed-screen">
      {sections.length === 0 ? (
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
          initialNumToRender={12}
          windowSize={7}
          contentContainerStyle={{ padding: tokens.spacing.md, gap: tokens.spacing.sm }}
          ListEmptyComponent={
            <Text color="mutedForeground" testID="feed-no-match">
              {t('feed.noMatch')}
            </Text>
          }
          renderItem={({ item }) =>
            f.section ? (
              <CowCard
                cow={item}
                section={f.section}
                refusal={f.refusals[item.cattle_id] ?? null}
                disabled={f.submitting}
                onRefusal={(kg) => f.setRefusal(item.cattle_id, kg)}
              />
            ) : null
          }
        />
      )}

      {sections.length > 0 ? (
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
          ) : f.pendingCount === 0 ? (
            <Text color="mutedForeground">{t('feed.nothingPending')}</Text>
          ) : null}
          <Button
            label={f.submitting ? t('feed.confirming') : t('feed.confirm', { count: format.number(f.pendingCount) })}
            onPress={() => void f.confirm()}
            disabled={confirmDisabled}
            loading={f.submitting}
            fullWidth
            testID="feed-confirm"
          />
        </View>
      ) : null}
    </View>
  );
}
