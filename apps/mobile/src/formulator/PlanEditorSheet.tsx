/**
 * Plan editor (T-20261222-galib-11): create a feed plan, or edit one (`plan` set). Sheet anatomy per LESSONS 2026-12-16: a
 * fixed header (title, close, error line), a scrolling body, a pinned footer (Cancel + Save). A plan is a daily ration per
 * animal: bought feed items (the shared picker) and prepared recipes (the recipe picker), each with kg as fed per head per
 * day. The fit is the server's own preview (`usePlanPreview`) against an average animal typed by hand or one saved cow, a
 * beat after the last keystroke; a nutrient the feeds do not measure reads "Not measured", never 0. Saving an edit sends the
 * whole line list (the server replaces it). Needs `feed.create` / `feed.update`; online only; the save is guarded.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { cattleTitle } from '../cattle/cattle-model.ts';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import { KgInput } from '../feed/KgInput.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { DecimalField } from './DecimalField.tsx';
import { FeedItemPickerSheet } from './FeedItemPickerSheet.tsx';
import { FitGrid } from './FitGrid.tsx';
import { RecipePickerSheet } from './RecipePickerSheet.tsx';
import { ANIMAL_LIMITS, type PickItem, type RecipeRow } from './formulator-model.ts';
import {
  DEFAULT_REFERENCE,
  PLAN_MAX_KG,
  PLAN_NAME_MAX,
  PLAN_NOTES_MAX,
  addPlanLine,
  buildCreatePlanBody,
  buildUpdatePlanBody,
  draftFromPlan,
  emptyPlanDraft,
  lineKey,
  planDraftError,
  removePlanLine,
  setPlanLineKg,
  type PlanDraft,
  type PlanDraftError,
  type PlanReference,
  type PlanRow,
} from './plans-model.ts';
import { usePlanPreview } from './usePlanPreview.ts';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';
import { SkeletonBlock, SkeletonGroup } from '../components/display/Skeleton.tsx';

export interface PlanEditorSheetProps {
  visible: boolean;
  /** The plan being edited; null = a new plan. */
  plan: PlanRow | null;
  onClose: () => void;
  onSaved: () => void;
  testID?: string;
}

const ERROR_KEY: Record<PlanDraftError, MessageKey> = {
  name: 'formulator.plans.editor.error.name',
  noLines: 'formulator.plans.editor.error.noLines',
  tooMany: 'formulator.plans.editor.error.tooMany',
  amount: 'formulator.plans.editor.error.amount',
};

export function PlanEditorSheet({ visible, plan, onClose, onSaved, testID = 'plan-editor' }: PlanEditorSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const toast = useToast();

  const [draft, setDraft] = useState<PlanDraft>(() => emptyPlanDraft());
  const [feedOpen, setFeedOpen] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [cowOpen, setCowOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const busy = useRef(false);

  // A fresh form every time the sheet opens.
  useEffect(() => {
    if (visible) {
      setDraft(plan ? draftFromPlan(plan) : emptyPlanDraft());
      setFormError(null);
      setShowErrors(false);
      setSubmitting(false);
      busy.current = false;
    }
  }, [visible, plan]);

  const preview = usePlanPreview(draft.lines, draft.reference, visible);
  const error = planDraftError(draft);
  const feedIds = useMemo(() => new Set(draft.lines.filter((l) => l.lineType === 'FEED_ITEM').map((l) => l.refId)), [draft.lines]);
  const recipeIds = useMemo(() => new Set(draft.lines.filter((l) => l.lineType === 'PREPARED').map((l) => l.refId)), [draft.lines]);
  const totalKg = useMemo(() => Math.round(draft.lines.reduce((a, l) => a + (l.kgPerDay ?? 0), 0) * 100) / 100, [draft.lines]);

  const setReference = useCallback((reference: PlanReference) => setDraft((d) => ({ ...d, reference })), []);

  const toggleFeed = useCallback((item: PickItem) => {
    setDraft((d) => {
      const key = lineKey('FEED_ITEM', item.id);
      return { ...d, lines: d.lines.some((l) => l.key === key) ? removePlanLine(d.lines, key) : addPlanLine(d.lines, 'FEED_ITEM', item.id, item.name) };
    });
  }, []);
  const toggleRecipe = useCallback((recipe: RecipeRow) => {
    setDraft((d) => {
      const key = lineKey('PREPARED', recipe.id);
      return { ...d, lines: d.lines.some((l) => l.key === key) ? removePlanLine(d.lines, key) : addPlanLine(d.lines, 'PREPARED', recipe.id, recipe.name) };
    });
  }, []);

  const submit = async () => {
    if (busy.current) return;
    setShowErrors(true);
    if (error !== null) {
      setFormError(t(ERROR_KEY[error]));
      return;
    }
    busy.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      if (plan) await client.patch(`/feed/plans/${encodeURIComponent(plan.id)}`, buildUpdatePlanBody(draft));
      else await client.post('/feed/plans', buildCreatePlanBody(draft));
      toast.show({ message: t('formulator.plans.editor.saved'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch {
      setFormError(t('formulator.plans.editor.saveFailed'));
      busy.current = false;
      setSubmitting(false);
    }
  };

  const ref = draft.reference;
  const averageError = (field: 'weight' | 'milk'): string | undefined => {
    if (!showErrors || ref.mode !== 'average') return undefined;
    const v = field === 'weight' ? ref.weightKg : ref.milkLitres;
    const lim = field === 'weight' ? ANIMAL_LIMITS.weightKg : ANIMAL_LIMITS.milkLitres;
    return v === null || v < lim.min || v > lim.max ? t('formulator.builder.target.limits') : undefined;
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} dismissable={!submitting} scrollable={false} heightFraction={0.94} testID={testID}>
        <View style={{ flex: 1, gap: tokens.spacing.sm }}>
          <View style={{ gap: tokens.spacing.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <SheetTitle>{t(plan ? 'formulator.plans.editor.titleEdit' : 'formulator.plans.editor.titleNew')}</SheetTitle>
              </View>
              <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" disabled={submitting} onPress={onClose} testID={`${testID}-close`} />
            </View>
            {formError ? (
              <Text role="label" color="destructiveText" testID={`${testID}-error`}>
                {formError}
              </Text>
            ) : null}
          </View>

          {/* The body bleeds 4dp past the sheet padding and pads back, so the focus ring of an edge field is not clipped (LESSONS 2026-12-22). */}
          <KeyboardScrollView
            style={{ flex: 1, marginHorizontal: -4 }}
            contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm, paddingHorizontal: 4, paddingTop: 4 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID={`${testID}-body`}
          >
            <Text role="caption" color="mutedForeground">
              {t('formulator.plans.editor.requiredLegend')}
            </Text>

            <TextField
              label={`${t('formulator.plans.editor.name')} *`}
              value={draft.name}
              onChangeText={(v) => setDraft((d) => ({ ...d, name: v }))}
              maxLength={PLAN_NAME_MAX}
              error={showErrors && error === 'name' ? t(ERROR_KEY.name) : undefined}
              testID={`${testID}-name`}
            />
            <TextField
              label={t('formulator.plans.editor.notes')}
              optional
              value={draft.notes}
              onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))}
              maxLength={PLAN_NOTES_MAX}
              multiline
              testID={`${testID}-notes`}
            />

            <View style={{ gap: tokens.spacing.sm }}>
              <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                {`${t('formulator.plans.editor.lines')} *`}
              </Text>
              {draft.lines.length === 0 ? (
                <Text role="caption" color={showErrors && error === 'noLines' ? 'destructiveText' : 'mutedForeground'} testID={`${testID}-no-lines`}>
                  {t('formulator.plans.editor.noLines')}
                </Text>
              ) : (
                draft.lines.map((line) => (
                  <View
                    key={line.key}
                    testID={`${testID}-line-${line.refId}`}
                    style={{
                      alignItems: 'stretch',
                      gap: tokens.spacing.xs,
                      paddingVertical: tokens.spacing.xs,
                      borderBottomWidth: 1,
                      borderBottomColor: colors.border,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text role="body" color="foreground" style={{ fontWeight: '600' }}>
                        {line.name}
                      </Text>
                      {line.lineType === 'PREPARED' ? (
                        <Text role="caption" color="mutedForeground">
                          {t('formulator.plans.detail.recipe')}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: tokens.spacing.xs }}>
                      <KgInput
                        compact
                        label={t('formulator.plans.editor.lines')}
                        accessibilityName={t('formulator.plans.editor.amountFor', { name: line.name })}
                        value={line.kgPerDay}
                        onChange={(kg) => setDraft((d) => ({ ...d, lines: setPlanLineKg(d.lines, line.key, kg) }))}
                        max={PLAN_MAX_KG}
                        testID={`${testID}-amount-${line.refId}`}
                      />
                      <IconButton
                        icon="close"
                        accessibilityLabel={t('formulator.plans.editor.remove', { name: line.name })}
                        variant="ghost"
                        size="md"
                        onPress={() => setDraft((d) => ({ ...d, lines: removePlanLine(d.lines, line.key) }))}
                        testID={`${testID}-remove-${line.refId}`}
                      />
                    </View>
                  </View>
                ))
              )}
              {showErrors && (error === 'amount' || error === 'tooMany') ? (
                <Text role="caption" color="destructiveText">
                  {t(ERROR_KEY[error])}
                </Text>
              ) : null}
              <View style={{ gap: tokens.spacing.sm }}>
                <View style={{ flex: 1, flexDirection: 'row' }}>
                  <Button label={t('formulator.plans.editor.addFeed')} leadingIcon="plus" variant="secondary" size="md" grow onPress={() => setFeedOpen(true)} testID={`${testID}-add-feed`} />
                </View>
                <View style={{ flex: 1, flexDirection: 'row' }}>
                  <Button label={t('formulator.plans.editor.addRecipe')} leadingIcon="plus" variant="secondary" size="md" grow onPress={() => setRecipeOpen(true)} testID={`${testID}-add-recipe`} />
                </View>
              </View>
              {draft.lines.length > 0 ? (
                <Text role="label" color="foreground" style={{ fontWeight: '700' }} testID={`${testID}-total`}>
                  {t('formulator.plans.editor.total', { kg: format.numberSafe(totalKg, { fractionDigits: 2 }) })}
                </Text>
              ) : null}
            </View>

            <View style={{ gap: tokens.spacing.sm }}>
              <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                {t('formulator.plans.editor.check')}
              </Text>
              <FilterChips
                options={[
                  { key: 'average', label: t('formulator.plans.editor.check.average'), testID: `${testID}-check-average` },
                  { key: 'cow', label: t('formulator.plans.editor.check.cow'), testID: `${testID}-check-cow` },
                ]}
                selected={ref.mode}
                onSelect={(k) => setReference(k === 'cow' ? { mode: 'cow', cattleId: '', label: '' } : DEFAULT_REFERENCE)}
                accessibilityLabel={t('formulator.plans.editor.check')}
              />
              {ref.mode === 'average' ? (
                <View style={{ gap: tokens.spacing.sm }}>
                  <View style={{ flex: 1 }}>
                    <DecimalField
                      label={t('formulator.builder.target.weight')}
                      value={ref.weightKg}
                      onChange={(v) => setReference({ ...ref, weightKg: v })}
                      unit={t('formulator.unit.kg')}
                      max={ANIMAL_LIMITS.weightKg.max}
                      decimals={0}
                      error={averageError('weight')}
                      testID={`${testID}-weight`}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <DecimalField
                      label={t('formulator.builder.target.milk')}
                      value={ref.milkLitres}
                      onChange={(v) => setReference({ ...ref, milkLitres: v })}
                      unit="L"
                      max={ANIMAL_LIMITS.milkLitres.max}
                      decimals={1}
                      error={averageError('milk')}
                      testID={`${testID}-milk`}
                    />
                  </View>
                </View>
              ) : (
                <Button
                  label={ref.cattleId ? `${t('formulator.plans.editor.check.changeCow')}: ${ref.label}` : t('formulator.plans.editor.check.pickCow')}
                  variant="secondary"
                  size="md"
                  onPress={() => setCowOpen(true)}
                  testID={`${testID}-pick-cow`}
                />
              )}

              {preview.status === 'idle' ? (
                <Text role="caption" color="mutedForeground" testID={`${testID}-fit-hint`}>
                  {t('formulator.plans.editor.fitHint')}
                </Text>
              ) : preview.status === 'loading' && !preview.fit ? (
                <SkeletonGroup testID={`${testID}-fit-loading`}>
                  <View style={{ gap: tokens.spacing.sm }}>
                    <SkeletonBlock height={14} />
                    <SkeletonBlock height={14} />
                    <SkeletonBlock width="70%" height={14} />
                  </View>
                </SkeletonGroup>
              ) : preview.status === 'error' ? (
                <View style={{ gap: tokens.spacing.xs }}>
                  <Text role="caption" color="destructiveText" testID={`${testID}-fit-error`}>
                    {t('formulator.plans.editor.fitFailed')}
                  </Text>
                  <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={preview.retry} />
                </View>
              ) : preview.fit ? (
                <View style={{ gap: tokens.spacing.xs }}>
                  <FitGrid rows={preview.fit.rows} testID={`${testID}-fit`} />
                  {!preview.fit.complete ? (
                    <Text role="caption" color="mutedForeground" testID={`${testID}-fit-incomplete`}>
                      {t('formulator.plans.detail.fitIncomplete')}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </KeyboardScrollView>

          <View
            testID={`${testID}-footer`}
            style={{ flexDirection: 'row', gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}
          >
            <View style={{ flex: 1, flexDirection: 'row' }}>
              <Button label={t('common.cancel')} variant="secondary" size="lg" grow disabled={submitting} onPress={onClose} testID={`${testID}-cancel`} />
            </View>
            <View style={{ flex: 1, flexDirection: 'row' }}>
              <Button label={t('formulator.plans.editor.save')} variant="primary" size="lg" grow loading={submitting} onPress={() => void submit()} testID={`${testID}-save`} />
            </View>
          </View>
        </View>
      </SheetModal>

      <FeedItemPickerSheet visible={visible && feedOpen} selectedIds={feedIds} onToggle={toggleFeed} onClose={() => setFeedOpen(false)} />
      <RecipePickerSheet visible={visible && recipeOpen} selectedIds={recipeIds} onToggle={toggleRecipe} onClose={() => setRecipeOpen(false)} />
      <AnimalPickerModal
        visible={visible && cowOpen}
        mode="single"
        title={t('formulator.plans.editor.check.pickCow')}
        onClose={() => setCowOpen(false)}
        onConfirm={(selected) => {
          const cow = selected[0];
          if (cow) setReference({ mode: 'cow', cattleId: cow.id, label: cattleTitle(cow) });
          setCowOpen(false);
        }}
      />
    </>
  );
}
