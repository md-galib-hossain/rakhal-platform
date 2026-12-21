/**
 * Feed configuration sheet (T-20261216-galib-07): everything about ONE animal's feeding, opened from her card.
 * Two views in one sheet (a second Modal on top of a Modal is unreliable on Android): the lines (edit) and the picker
 * (`FeedPickerView`: add or remove feed items, apply a plan template). "Remove all" empties her feed for the day (plan
 * lines included) so she can be fed other items; there is no separate "unlink the plan" step.
 * Every change is per animal and only ever changes what is sent to `POST /feed/grid/confirm`: the shared plan and the
 * other animals on it are never touched. The bottom bar of the screen still saves the day.
 */
import { useEffect, useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FeedPickerView } from './FeedPickerView.tsx';
import { KgInput } from './KgInput.tsx';
import { MAX_LINE_KG, fitTone, totalKg, type FeedCow, type FeedLine } from './feed-model.ts';
import type { useFeedScreen } from './useFeedScreen.ts';

type Feed = ReturnType<typeof useFeedScreen>;
type View_ = 'edit' | 'add';

export interface FeedConfigSheetProps {
  cow: FeedCow | null;
  f: Feed;
  onClose: () => void;
}

/** One feed line: name (+ where it came from) on the left, the kg box and a remove button on the right. */
function LineRow({ line, showTag, disabled, f, cattleId }: { line: FeedLine; showTag: boolean; disabled: boolean; f: Feed; cattleId: string }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  // At large text the name, its tag and the kg box cannot share one line: stack them, so no label is squeezed or clipped.
  const stacked = useWindowDimensions().fontScale >= 1.3;
  return (
    <View
      testID={`feed-line-${line.key}`}
      style={{
        flexDirection: stacked ? 'column' : 'row',
        alignItems: stacked ? 'stretch' : 'center',
        gap: tokens.spacing.sm,
        paddingVertical: tokens.spacing.xs,
        paddingLeft: tokens.spacing.sm,
        paddingRight: tokens.spacing.xs,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.md,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flex: stacked ? undefined : 1, minWidth: 0, gap: 4 }}>
        <Text role="label" weight="semibold">
          {line.name}
        </Text>
        {showTag ? (
          <View style={{ flexDirection: 'row', flexShrink: 1 }}>
            <StatusBadge
              tone={line.planLineId ? 'success' : 'info'}
              label={line.planLineId ? t('feed.fromPlan') : t('feed.addedByYou')}
              singleLine
              testID={`feed-tag-${line.key}`}
            />
          </View>
        ) : null}
        {line.source === null ? <StatusBadge tone="warning" label={t('feed.noBatch')} /> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: stacked ? 'space-between' : 'flex-end', gap: tokens.spacing.sm }}>
        {line.source === null ? null : (
          <KgInput
            compact
            label={t('feed.kgFor', { name: line.name })}
            accessibilityName={t('feed.kgFor', { name: line.name })}
            value={line.kg}
            onChange={(kg) => f.changeKg(cattleId, line.key, kg)}
            max={MAX_LINE_KG}
            disabled={disabled}
            testID={`feed-kg-${line.key}`}
          />
        )}
        <IconButton
          icon="close"
          variant="ghost"
          accessibilityLabel={`${t('feed.removeShort')}: ${line.name}`}
          onPress={() => f.dropLine(cattleId, line.key)}
          disabled={disabled}
          testID={`feed-remove-${line.key}`}
        />
      </View>
    </View>
  );
}

export function FeedConfigSheet({ cow, f, onClose }: FeedConfigSheetProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const stacked = useWindowDimensions().fontScale >= 1.3;
  const [view, setView] = useState<View_>('edit');
  const cattleId = cow?.cattle_id ?? null;

  useEffect(() => {
    setView('edit'); // a different animal (or a reopen) always starts on her lines
  }, [cattleId]);

  const lines = cow ? (f.linesByCow[cow.cattle_id] ?? []) : [];
  const planName = cow ? (f.planNames[cow.cattle_id] ?? null) : null;
  const hasPlanLines = lines.some((l) => l.planLineId);
  const total = totalKg(lines);
  const name = cow ? (cow.name ?? cow.tag_number) : '';
  const initial = name.trim().charAt(0).toUpperCase();

  return (
    <SheetModal
      visible={cow !== null}
      onRequestClose={view === 'edit' ? onClose : () => setView('edit')}
      testID="feed-config-sheet"
      // Both views are a fixed header and footer around their own scrolling list, so a button never scrolls away.
      scrollable={false}
      heightFraction={view === 'add' ? 0.88 : undefined}
    >
      {cow === null ? null : view === 'add' ? (
        <FeedPickerView cow={cow} f={f} onDone={() => setView('edit')} onCancel={() => setView('edit')} />
      ) : (
        <View style={{ flexShrink: 1, gap: tokens.spacing.sm }} testID={`feed-body-${cow.cattle_id}`}>
          {/* Header: who this is, her plan, and the ration check. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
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
            <View style={{ flex: 1, minWidth: 0 }}>
              <SheetTitle>{name}</SheetTitle>
              <Text role="caption" color="mutedForeground" numberOfLines={1}>
                {cow.name ? cow.tag_number : ' '}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
            {planName ? <StatusBadge tone="info" label={t('feed.sheetPlanChip', { plan: planName })} testID="feed-plan-banner" /> : null}
            {cow.program_conflict ? <StatusBadge tone="warning" label={t('feed.programConflict')} /> : null}
            {cow.fit && !cow.program_conflict && total > 0 ? (
              <StatusBadge tone={fitTone(cow.fit.severity)} label={t(`feed.fit.${cow.fit.severity}`)} />
            ) : null}
          </View>

          <ScrollView
            style={{ flexShrink: 1, flexGrow: 0 }}
            contentContainerStyle={{ gap: tokens.spacing.sm, paddingBottom: tokens.spacing.xs }}
            keyboardShouldPersistTaps="handled"
            testID="feed-lines-list"
          >
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 }}>
              <Text role="label" weight="semibold" color="mutedForeground" style={{ flexShrink: 1 }}>
                {t('feed.sheetFeedHeading')}
              </Text>
              {lines.length > 0 ? (
                <Button
                  label={t('feed.removeAll')}
                  variant="ghost"
                  size="md"
                  onPress={() => f.removePlan(cow.cattle_id)}
                  disabled={f.submitting}
                  testID="feed-remove-all"
                />
              ) : null}
            </View>

            {lines.length === 0 ? (
              <Text color="mutedForeground" testID="feed-no-lines">
                {t('feed.noLines')}
              </Text>
            ) : null}
            {lines.map((line) => (
              <LineRow
                key={line.key}
                line={line}
                showTag={planName !== null || hasPlanLines}
                disabled={f.submitting}
                f={f}
                cattleId={cow.cattle_id}
              />
            ))}

            {total > 0 ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs,
                  paddingLeft: tokens.spacing.sm,
                  paddingRight: tokens.spacing.xs,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: tokens.radius.md,
                  backgroundColor: colors.card,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text role="label" weight="semibold">
                    {t('feed.refusal')}
                  </Text>
                  <Text role="caption" color="mutedForeground">
                    {t('feed.refusalHint')}
                  </Text>
                </View>
                <KgInput
                  compact
                  label={t('feed.refusal')}
                  value={f.refusals[cow.cattle_id] ?? null}
                  onChange={(kg) => f.setRefusal(cow.cattle_id, kg)}
                  max={total}
                  disabled={f.submitting}
                  testID={`feed-refusal-${cow.cattle_id}`}
                />
              </View>
            ) : null}
          </ScrollView>

          {/* Fixed footer: the total and the two actions never scroll away. */}
          <View style={{ gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
              <Text weight="semibold">{t('feed.totalLabel')}</Text>
              <Text weight="semibold" testID="feed-config-total">
                {t('feed.kgValue', { kg: format.number(total, { fractionDigits: 1 }) })}
              </Text>
            </View>
            <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.spacing.sm }}>
              <View style={stacked ? undefined : { flex: 1 }}>
                <Button
                  label={t('feed.addFeed')}
                  variant="secondary"
                  size="lg"
                  fullWidth
                  leadingIcon="plus"
                  onPress={() => setView('add')}
                  disabled={f.submitting}
                  testID="feed-add-line"
                />
              </View>
              <View style={stacked ? undefined : { flex: 1 }}>
                <Button label={t('feed.doneEditing')} size="lg" fullWidth onPress={onClose} testID="feed-config-done" />
              </View>
            </View>
          </View>
        </View>
      )}
    </SheetModal>
  );
}
