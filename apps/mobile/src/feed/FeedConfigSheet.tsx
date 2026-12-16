/**
 * Feed configuration sheet (T-20261216-galib-07): everything about ONE animal's feeding, opened from her card.
 * Three views in one sheet (a second Modal on top of a Modal is unreliable on Android): the lines (edit), the picker
 * that adds a feed item or applies a plan template (add), and the "remove plan" explanation (detach).
 * Every change is per animal and only ever changes what is sent to `POST /feed/grid/confirm`: the shared plan and the
 * other animals on it are never touched. The bottom bar of the screen still saves the day.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { KgInput } from './KgInput.tsx';
import { MAX_LINE_KG, fitTone, totalKg, type FeedCow, type FeedLine, type PlanOption, type SourceOption } from './feed-model.ts';
import type { useFeedScreen } from './useFeedScreen.ts';

type Feed = ReturnType<typeof useFeedScreen>;
type View_ = 'edit' | 'add' | 'detach';

export interface FeedConfigSheetProps {
  cow: FeedCow | null;
  f: Feed;
  onClose: () => void;
}

function LineEditor({ line, showTag, disabled, f, cattleId }: { line: FeedLine; showTag: boolean; disabled: boolean; f: Feed; cattleId: string }) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  return (
    <View
      testID={`feed-line-${line.key}`}
      style={{
        gap: tokens.spacing.sm,
        padding: tokens.spacing.md,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: tokens.radius.md,
        backgroundColor: colors.card,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
        <View style={{ flex: 1, gap: tokens.spacing.xs }}>
          <Text role="label" weight="semibold">
            {line.name}
          </Text>
          {showTag ? (
            <View style={{ flexDirection: 'row' }}>
              <StatusBadge
                tone={line.planLineId ? 'success' : 'info'}
                label={line.planLineId ? t('feed.fromPlan') : t('feed.addedByYou')}
                testID={`feed-tag-${line.key}`}
              />
            </View>
          ) : null}
        </View>
        <Button
          label={t('feed.removeShort')}
          variant="ghost"
          size="md"
          onPress={() => f.dropLine(cattleId, line.key)}
          disabled={disabled}
          testID={`feed-remove-${line.key}`}
        />
      </View>
      {line.source === null ? (
        <StatusBadge tone="warning" label={t('feed.noBatch')} />
      ) : (
        <KgInput
          label={t('feed.quantity')}
          accessibilityName={t('feed.kgFor', { name: line.name })}
          value={line.kg}
          onChange={(kg) => f.changeKg(cattleId, line.key, kg)}
          max={MAX_LINE_KG}
          disabled={disabled}
          testID={`feed-kg-${line.key}`}
        />
      )}
    </View>
  );
}

function AddView({ cow, f, onBack }: { cow: FeedCow; f: Feed; onBack: () => void }) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  const format = useFormat();
  const have = new Set((f.linesByCow[cow.cattle_id] ?? []).flatMap((l) => (l.source ? [l.source.itemId] : [])));

  const pickItem = (s: SourceOption) => {
    f.addSource(cow.cattle_id, s);
    onBack();
  };
  const pickPlan = (p: PlanOption) => {
    f.applyPlan(cow.cattle_id, p);
    onBack();
  };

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
        </>
      )}
      <Button label={t('common.cancel')} variant="secondary" onPress={onBack} testID="feed-add-back" />
    </View>
  );
}

export function FeedConfigSheet({ cow, f, onClose }: FeedConfigSheetProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const [view, setView] = useState<View_>('edit');
  const cattleId = cow?.cattle_id ?? null;

  useEffect(() => {
    setView('edit'); // a different animal (or a reopen) always starts on her lines
  }, [cattleId]);

  const lines = cow ? (f.linesByCow[cow.cattle_id] ?? []) : [];
  const planName = cow ? (f.planNames[cow.cattle_id] ?? null) : null;
  const hasPlanLines = lines.some((l) => l.planLineId);
  const total = totalKg(lines);
  const title = cow ? (cow.name ? `${cow.tag_number} · ${cow.name}` : cow.tag_number) : '';

  return (
    <SheetModal visible={cow !== null} onRequestClose={view === 'edit' ? onClose : () => setView('edit')} testID="feed-config-sheet">
      {cow === null ? null : view === 'add' ? (
        <AddView cow={cow} f={f} onBack={() => setView('edit')} />
      ) : view === 'detach' ? (
        <View style={{ gap: tokens.spacing.md }} testID="feed-detach-view">
          <SheetTitle>{t('feed.detachTitle')}</SheetTitle>
          <Text color="mutedForeground">{t('feed.detachMessage', { plan: planName ?? '', animal: cow.name ?? cow.tag_number })}</Text>
          <Button
            label={t('feed.detachConfirm')}
            variant="destructive"
            size="lg"
            onPress={() => {
              f.removePlan(cow.cattle_id);
              setView('edit');
            }}
            testID="feed-detach-confirm"
          />
          <Button label={t('common.cancel')} variant="secondary" size="lg" onPress={() => setView('edit')} testID="feed-detach-cancel" />
        </View>
      ) : (
        <View style={{ gap: tokens.spacing.md }} testID={`feed-body-${cow.cattle_id}`}>
          <SheetTitle>{title}</SheetTitle>

          {planName ? (
            <View
              testID="feed-plan-banner"
              style={{
                gap: tokens.spacing.xs,
                padding: tokens.spacing.md,
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: tokens.radius.md,
                backgroundColor: colors.muted,
              }}
            >
              <Text color="mutedForeground">{t('feed.planLabel')}</Text>
              <Text role="label" weight="semibold">
                {planName}
              </Text>
              <Text color="mutedForeground">{t('feed.planNote')}</Text>
              <View style={{ flexDirection: 'row' }}>
                <Button
                  label={t('feed.removePlan')}
                  variant="secondary"
                  size="md"
                  onPress={() => setView('detach')}
                  disabled={f.submitting}
                  testID="feed-detach-plan"
                />
              </View>
            </View>
          ) : (
            <Text color="mutedForeground" testID="feed-no-plan-note">
              {t('feed.noPlanNote')}
            </Text>
          )}

          {cow.program_conflict ? <StatusBadge tone="warning" label={t('feed.programConflict')} /> : null}
          {cow.fit && !cow.program_conflict && total > 0 ? (
            <View style={{ flexDirection: 'row' }}>
              <StatusBadge tone={fitTone(cow.fit.severity)} label={t(`feed.fit.${cow.fit.severity}`)} />
            </View>
          ) : null}

          {lines.length === 0 ? <Text color="mutedForeground">{t('feed.noLines')}</Text> : null}
          {lines.map((line) => (
            <LineEditor
              key={line.key}
              line={line}
              showTag={planName !== null || hasPlanLines}
              disabled={f.submitting}
              f={f}
              cattleId={cow.cattle_id}
            />
          ))}

          <Button
            label={t('feed.addFeed')}
            variant="secondary"
            leadingIcon="plus"
            onPress={() => setView('add')}
            disabled={f.submitting}
            testID="feed-add-line"
          />

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <Text weight="semibold">{t('feed.totalLabel')}</Text>
            <Text weight="semibold" testID="feed-config-total">
              {t('feed.kgValue', { kg: format.number(total, { fractionDigits: 1 }) })}
            </Text>
          </View>

          {total > 0 ? (
            <KgInput
              label={t('feed.refusal')}
              hint={t('feed.refusalHint')}
              value={f.refusals[cow.cattle_id] ?? null}
              onChange={(kg) => f.setRefusal(cow.cattle_id, kg)}
              max={total}
              disabled={f.submitting}
              testID={`feed-refusal-${cow.cattle_id}`}
            />
          ) : null}

          <Button label={t('feed.doneEditing')} size="lg" onPress={onClose} testID="feed-config-done" />
        </View>
      )}
    </SheetModal>
  );
}
