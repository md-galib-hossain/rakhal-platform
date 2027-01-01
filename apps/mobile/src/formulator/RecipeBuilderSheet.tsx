/**
 * Recipe builder (T-20261221-galib-01): create a Concentrate Mixer or a Feed Mixture (TMR), or edit a saved one when `recipe`
 * is given (T-20261227-galib-09). An edit first reads the recipe's feeds for their nutrition and price, keeps the kind (the
 * server never changes it) and sends only what changed. Sheet anatomy per LESSONS
 * 2026-12-16: a fixed header (title, close, error line), a scrolling body, a pinned footer (Cancel + Save).
 *
 * The totals and the per-nutrient fit are computed on the phone as the amounts are typed (`formula-math.ts`, `fit.ts`), so
 * they move at once with no round trip; the server recomputes and stores its own on save. A TMR is made for one cow or for
 * an average animal (weight and milk typed): the need comes from the server's model (`useRequirement`). A group is not a
 * target here: the API has no group target, and the web's "group" was really the group's first cow (findings W1).
 * "Scale to dry-matter need" does locally what the web's Normalize did silently or not at all (W2) and shows the effect.
 * Online only; the save is guarded against a double tap. No shadows (ADR-007).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { ApiError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { cattleTitle } from '../cattle/cattle-model.ts';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { SkeletonList, SkeletonBlock, SkeletonGroup } from '../components/display/Skeleton.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { FilterChips, type FilterChipOption } from '../components/forms/FilterChips.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { KgInput } from '../feed/KgInput.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useAnimalGroups } from '../cattle/useAnimalGroups.ts';
import { GroupTargetNote } from './GroupTargetNote.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { DecimalField } from './DecimalField.tsx';
import { FeedItemPickerSheet } from './FeedItemPickerSheet.tsx';
import { FitGrid, NUTRIENT_LABEL } from './FitGrid.tsx';
import { fitRows } from './fit.ts';
import { balanceScore, computeFormula, dmPctOfAsFed, pctOfDm, scaleToDm } from './formula-math.ts';
import {
  ANIMAL_LIMITS,
  MAX_AMOUNT_KG,
  RECIPE_KINDS,
  RECIPE_KIND_LABEL,
  RECIPE_NAME_MAX,
  addItem,
  buildCreateBody,
  buildUpdateBody,
  draftError,
  draftFromRecipe,
  editError,
  emptyDraft,
  feedItemIdsOf,
  removeItem,
  setAmount,
  toFeedLookup,
  toMathLines,
  validAnimal,
  withKind,
  type Draft,
  type DraftError,
  type DraftTarget,
  type PickItem,
  type RecipeDetail,
  type RecipeFeedLookup,
  type RecipeKind,
} from './formulator-model.ts';
import { useFitBands, useRequirement, type RequirementTarget } from './useRequirement.ts';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

export interface RecipeBuilderSheetProps {
  visible: boolean;
  /** The saved recipe to edit; leave out to create a new one. */
  recipe?: RecipeDetail | null;
  onClose: () => void;
  onSaved: () => void;
  testID?: string;
}

const ERROR_KEY: Record<DraftError, MessageKey> = {
  name: 'formulator.builder.error.name',
  noLines: 'formulator.builder.error.noLines',
  amount: 'formulator.builder.error.amount',
  target: 'formulator.builder.error.target',
  archivedFeed: 'formulator.builder.error.archivedFeed',
};

export function RecipeBuilderSheet({ visible, recipe = null, onClose, onSaved, testID = 'formulator-builder' }: RecipeBuilderSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const toast = useToast();

  const [draft, setDraft] = useState<Draft>(() => emptyDraft());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cowOpen, setCowOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  /** The saved recipe as the form first showed it; null while creating, or until an edit has loaded its feeds. */
  const [original, setOriginal] = useState<Draft | null>(null);
  const busy = useRef(false);
  const loading = recipe !== null && original === null;

  // A fresh form every time the sheet opens. An edit waits for the recipe's feeds, so the totals are right from the start;
  // a feed that cannot be read falls back to the figures saved with the recipe instead of blocking the edit.
  useEffect(() => {
    if (!visible) return;
    setFormError(null);
    setShowErrors(false);
    setSubmitting(false);
    setOriginal(null);
    busy.current = false;
    if (recipe === null) {
      setDraft(emptyDraft());
      return;
    }
    let alive = true;
    const readFeed = async (feedId: string): Promise<[string, RecipeFeedLookup]> => {
      try {
        const res = await client.get<unknown>(`/inventory/feed-items/${encodeURIComponent(feedId)}`);
        return [feedId, toFeedLookup(res.data)];
      } catch {
        return [feedId, { item: null, archived: false }];
      }
    };
    const readCow = async (): Promise<string> => {
      if (recipe.targetType !== 'INDIVIDUAL' || recipe.cattleId === null) return '';
      try {
        const res = await client.get<{ tagNumber?: string; name?: string | null }>(`/cattle/${encodeURIComponent(recipe.cattleId)}`);
        return cattleTitle({ tagNumber: res.data.tagNumber ?? '', name: res.data.name ?? null });
      } catch {
        return '';
      }
    };
    void Promise.all([Promise.all(feedItemIdsOf(recipe).map(readFeed)), readCow()]).then(([feeds, cow]) => {
      if (!alive) return;
      const loaded = draftFromRecipe(recipe, new Map(feeds), cow);
      setDraft(loaded);
      setOriginal(loaded);
    });
    return () => {
      alive = false;
    };
  }, [visible, recipe, client]);

  const target = draft.target;
  const needTarget: RequirementTarget = useMemo(() => {
    if (draft.kind !== 'FEED_MIXTURE') return null;
    if (target.mode === 'cow') return target.cattleId ? { cattleId: target.cattleId } : null;
    if (target.mode === 'group') return target.groupId ? { groupId: target.groupId } : null;
    if (target.mode === 'average') {
      const animal = validAnimal(target.weightKg, target.milkLitres);
      return animal ? { animal } : null;
    }
    return null;
  }, [draft.kind, target]);
  const need = useRequirement(needTarget, visible);
  const groupList = useAnimalGroups();
  const bands = useFitBands(visible);

  const math = useMemo(() => computeFormula(toMathLines(draft.lines)), [draft.lines]);
  const needs = useMemo(() => need.requirement?.needs ?? {}, [need.requirement]);
  const rows = useMemo(() => fitRows(math.totals, math.unmeasured, needs, bands), [math, needs, bands]);
  const dmNeed = needs.dm?.need ?? null;
  const cpNeed = needs.cp?.need ?? null;
  const meNeed = needs.me?.need ?? null;
  const score =
    dmNeed !== null && cpNeed !== null && meNeed !== null && math.asFedKg > 0
      ? balanceScore(math.totals, { dm: dmNeed, cp: cpNeed, me: meNeed })
      : null;

  const error = original ? editError(original, draft) : draftError(draft);
  const selectedIds = useMemo(() => new Set(draft.lines.map((l) => l.item.id)), [draft.lines]);

  const setTarget = useCallback((next: DraftTarget) => setDraft((d) => ({ ...d, target: next })), []);

  const kindOptions: FilterChipOption<RecipeKind>[] = RECIPE_KINDS.map((k) => ({
    key: k,
    label: t(RECIPE_KIND_LABEL[k]),
    testID: `formulator-builder-kind-${k}`,
  }));

  const toggleItem = useCallback((item: PickItem) => {
    setDraft((d) => ({ ...d, lines: d.lines.some((l) => l.item.id === item.id) ? removeItem(d.lines, item.id) : addItem(d.lines, item) }));
  }, []);

  const scale = () => {
    if (dmNeed === null) return;
    const amounts = scaleToDm(toMathLines(draft.lines), dmNeed);
    setDraft((d) => ({ ...d, lines: d.lines.map((l, i) => ({ ...l, amountKg: amounts[i] ?? l.amountKg })) }));
    toast.show({ message: t('formulator.builder.scaled'), tone: 'success', bottomOffset: 90 });
  };

  const submit = async () => {
    if (busy.current || loading) return;
    setShowErrors(true);
    if (error !== null) {
      setFormError(t(ERROR_KEY[error]));
      return;
    }
    busy.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      if (recipe && original) {
        const body = buildUpdateBody(original, draft);
        if (Object.keys(body).length === 0) {
          onClose();
          return;
        }
        await client.patch(`/feed/concentrations/${encodeURIComponent(recipe.id)}`, body);
      } else {
        await client.post('/feed/concentrations', buildCreateBody(draft));
      }
      toast.show({ message: t('formulator.builder.saved'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch (e) {
      // 400 = the server refused the recipe itself; telling the farmer to check the connection would be wrong.
      setFormError(t(e instanceof ApiError && e.status === 400 ? 'formulator.builder.error.refused' : 'formulator.builder.saveFailed'));
      busy.current = false;
      setSubmitting(false);
    }
  };

  const averageError = (field: 'weight' | 'milk'): string | undefined => {
    if (!showErrors || target.mode !== 'average') return undefined;
    const v = field === 'weight' ? target.weightKg : target.milkLitres;
    const lim = field === 'weight' ? ANIMAL_LIMITS.weightKg : ANIMAL_LIMITS.milkLitres;
    return v === null || v < lim.min || v > lim.max ? t('formulator.builder.target.limits') : undefined;
  };

  const money = (n: number) => format.moneySafe(n);
  const kgText = (n: number) => `${format.numberSafe(n, { fractionDigits: 2 })} ${t('formulator.unit.kg')}`;

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} dismissable={!submitting} scrollable={false} heightFraction={0.94} testID={testID}>
        <View style={{ flex: 1, gap: tokens.spacing.sm }}>
          <View style={{ gap: tokens.spacing.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <SheetTitle>{t(recipe ? 'formulator.builder.titleEdit' : 'formulator.builder.title')}</SheetTitle>
              </View>
              <IconButton
                icon="close"
                accessibilityLabel={t('picker.close')}
                variant="ghost"
                size="md"
                disabled={submitting}
                onPress={onClose}
                testID={`${testID}-close`}
              />
            </View>
            {formError ? (
              <Text role="label" color="destructiveText" testID={`${testID}-error`}>
                {formError}
              </Text>
            ) : null}
          </View>

          <KeyboardScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID={`${testID}-body`}
          >
            {loading ? (
              <View testID={`${testID}-loading`}>
                <SkeletonList rows={5} />
              </View>
            ) : (
              <>
                <Text role="caption" color="mutedForeground">
                  {t('formulator.builder.requiredLegend')}
                </Text>

                {recipe ? (
                  <View style={{ gap: tokens.spacing.xs }}>
                    {/* Text, not a badge: at 200% Bangla a badge here cut off its second word (seen on the emulator). */}
                    <Text role="label" color="foreground" testID={`${testID}-kind`}>
                      {t(RECIPE_KIND_LABEL[recipe.kind])}
                    </Text>
                    {recipe.finalized ? (
                      <Text role="caption" color="mutedForeground" testID={`${testID}-finalized-note`}>
                        {t(recipe.kind === 'CONCENTRATE_TEMPLATE' ? 'formulator.builder.editFinalizedMixer' : 'formulator.builder.editFinalizedTmr')}
                      </Text>
                    ) : null}
                  </View>
                ) : (
                  <FilterChips
                    options={kindOptions}
                    selected={draft.kind}
                    onSelect={(k) => setDraft((d) => withKind(d, k))}
                    accessibilityLabel={t('formulator.kinds.label')}
                    testID={`${testID}-kinds`}
                  />
                )}

                <TextField
                  label={`${t('formulator.builder.name')} *`}
                  value={draft.name}
                  onChangeText={(v) => setDraft((d) => ({ ...d, name: v }))}
                  maxLength={RECIPE_NAME_MAX}
                  error={showErrors && error === 'name' ? t(ERROR_KEY.name) : undefined}
                  testID={`${testID}-name`}
                />

                {draft.kind === 'FEED_MIXTURE' ? (
                  <View style={{ gap: tokens.spacing.sm }}>
                    <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                      {t('formulator.builder.target')}
                    </Text>
                    <FilterChips
                      options={[
                        { key: 'average', label: t('formulator.builder.target.average'), testID: `${testID}-target-average` },
                        { key: 'cow', label: t('formulator.builder.target.cow'), testID: `${testID}-target-cow` },
                        { key: 'group', label: t('formulator.builder.target.group'), testID: `${testID}-target-group` },
                      ]}
                      selected={target.mode === 'cow' ? 'cow' : target.mode === 'group' ? 'group' : 'average'}
                      onSelect={(k) =>
                        setTarget(
                          k === 'cow'
                            ? { mode: 'cow', cattleId: '', label: '' }
                            : k === 'group'
                              ? { mode: 'group', groupId: '', label: '' }
                              : { mode: 'average', weightKg: 550, milkLitres: 20 },
                        )
                      }
                      accessibilityLabel={t('formulator.builder.target')}
                    />
                    {target.mode === 'average' ? (
                      <View style={{ gap: tokens.spacing.sm }}>
                        <View style={{ flex: 1 }}>
                          <DecimalField
                            label={t('formulator.builder.target.weight')}
                            value={target.weightKg}
                            onChange={(v) => setTarget({ ...target, weightKg: v })}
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
                            value={target.milkLitres}
                            onChange={(v) => setTarget({ ...target, milkLitres: v })}
                            unit="L"
                            max={ANIMAL_LIMITS.milkLitres.max}
                            decimals={1}
                            error={averageError('milk')}
                            testID={`${testID}-milk`}
                          />
                        </View>
                      </View>
                    ) : target.mode === 'group' ? (
                      <View style={{ gap: tokens.spacing.xs }} testID={`${testID}-groups`}>
                        {groupList.groups.length === 0 && !groupList.loading ? (
                          <Text role="caption" color="mutedForeground">
                            {t('formulator.builder.target.noGroups')}
                          </Text>
                        ) : (
                          groupList.groups.map((g) => (
                            <Button
                              key={g.id}
                              label={t('formulator.builder.target.groupCount', { name: g.name, count: g.memberCount ?? 0 })}
                              variant={target.groupId === g.id ? 'primary' : 'secondary'}
                              size="md"
                              onPress={() => setTarget({ mode: 'group', groupId: g.id, label: g.name })}
                              testID={`${testID}-group-${g.id}`}
                            />
                          ))
                        )}
                        {showErrors && error === 'target' ? (
                          <Text role="caption" color="destructiveText">
                            {t(ERROR_KEY.target)}
                          </Text>
                        ) : null}
                        {need.group ? (
                          <GroupTargetNote
                            memberCount={need.group.memberCount}
                            removed={need.group.removed}
                            warning={need.group.warning}
                            testID={`${testID}-group-note`}
                          />
                        ) : null}
                      </View>
                    ) : target.mode === 'cow' ? (
                      <View style={{ gap: tokens.spacing.xs }}>
                        <Button
                          label={target.cattleId ? [t('formulator.builder.target.changeCow'), target.label].filter(Boolean).join(': ') : t('formulator.builder.target.pickCow')}
                          variant="secondary"
                          size="md"
                          onPress={() => setCowOpen(true)}
                          testID={`${testID}-pick-cow`}
                        />
                        {showErrors && error === 'target' ? (
                          <Text role="caption" color="destructiveText">
                            {t(ERROR_KEY.target)}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                    {need.status === 'ready' && need.requirement?.weightKg != null && need.requirement.milkLitres != null ? (
                      <Text role="caption" color="mutedForeground" testID={`${testID}-based-on`}>
                        {t('formulator.builder.basedOn', {
                          weight: format.numberSafe(need.requirement.weightKg),
                          milk: format.numberSafe(need.requirement.milkLitres, { fractionDigits: 1 }),
                        })}
                      </Text>
                    ) : need.status === 'loading' ? (
                      <SkeletonGroup testID={`${testID}-need-loading`}>
                        <SkeletonBlock width="70%" height={12} />
                      </SkeletonGroup>
                    ) : need.status === 'error' ? (
                      <Text role="caption" color="destructiveText" testID={`${testID}-need-error`}>
                        {t('formulator.builder.needFailed')}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                <View style={{ gap: tokens.spacing.sm }}>
                  <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                    {`${t('formulator.builder.items')} *`}
                  </Text>
                  {draft.lines.length === 0 ? (
                    <Text role="caption" color={showErrors && error === 'noLines' ? 'destructiveText' : 'mutedForeground'} testID={`${testID}-no-items`}>
                      {t('formulator.builder.noItems')}
                    </Text>
                  ) : (
                    draft.lines.map((line) => (
                      <View
                        key={line.item.id}
                        testID={`${testID}-line-${line.item.id}`}
                        style={{
                          alignItems: 'stretch',
                          gap: tokens.spacing.xs,
                          paddingVertical: tokens.spacing.xs,
                          borderBottomWidth: 1,
                          borderBottomColor: colors.border,
                        }}
                      >
                        <Text role="body" color="foreground" style={{ flex: 1, minWidth: 0, fontWeight: '600' }}>
                          {line.item.name}
                        </Text>
                        {line.archived ? (
                          <Text role="caption" color="destructiveText" testID={`${testID}-archived-${line.item.id}`}>
                            {t('formulator.builder.archivedFeed')}
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: tokens.spacing.xs }}>
                          <KgInput
                            compact
                            label={t('formulator.builder.items')}
                            accessibilityName={t('formulator.builder.amountFor', { name: line.item.name })}
                            value={line.amountKg}
                            onChange={(kg) => setDraft((d) => ({ ...d, lines: setAmount(d.lines, line.item.id, kg) }))}
                            max={MAX_AMOUNT_KG}
                            testID={`${testID}-amount-${line.item.id}`}
                          />
                          <IconButton
                            icon="close"
                            accessibilityLabel={t('formulator.builder.remove', { name: line.item.name })}
                            variant="ghost"
                            size="md"
                            onPress={() => setDraft((d) => ({ ...d, lines: removeItem(d.lines, line.item.id) }))}
                            testID={`${testID}-remove-${line.item.id}`}
                          />
                        </View>
                      </View>
                    ))
                  )}
                  {showErrors && error === 'amount' ? (
                    <Text role="caption" color="destructiveText">
                      {t(ERROR_KEY.amount)}
                    </Text>
                  ) : null}
                  <Button
                    label={t('formulator.builder.addFeed')}
                    leadingIcon="plus"
                    variant="secondary"
                    size="md"
                    onPress={() => setPickerOpen(true)}
                    testID={`${testID}-add-feed`}
                  />
                </View>

                {draft.lines.length > 0 ? (
                  <View style={{ gap: tokens.spacing.sm }} testID={`${testID}-summary`}>
                    <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                      {t('formulator.builder.totals')}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.md }}>
                      <Stat label={t('formulator.builder.asFed')} value={math.asFedKg} digits={2} format={kgText} />
                      <Stat label={t('formulator.builder.dm')} value={math.totals.dm} digits={2} format={kgText} />
                      <Stat
                        label={math.unpricedLines > 0 ? t('formulator.builder.costMin', { count: format.numberSafe(math.unpricedLines) }) : t('formulator.builder.cost')}
                        value={math.costTk}
                        digits={2}
                        format={money}
                      />
                      {score !== null ? (
                        <Stat label={t('formulator.builder.score')} value={score} digits={0} format={(n) => `${format.numberSafe(n)}%`} />
                      ) : null}
                    </View>

                    {draft.kind === 'FEED_MIXTURE' && need.requirement ? (
                      <>
                        <FitGrid rows={rows} testID={`${testID}-fit`} />
                        {math.unmeasured.some((id) => needs[id] !== undefined) ? (
                          <Text role="caption" color="mutedForeground" testID={`${testID}-unmeasured`}>
                            {t('formulator.fit.unmeasured', {
                              names: math.unmeasured
                                .filter((id) => needs[id] !== undefined)
                                .map((id) => t(NUTRIENT_LABEL[id]))
                                .join(', '),
                            })}
                          </Text>
                        ) : null}
                        {dmNeed !== null ? (
                          <View style={{ gap: tokens.spacing.xs }}>
                            <Button
                              label={t('formulator.builder.scale')}
                              variant="secondary"
                              size="md"
                              disabled={math.totals.dm <= 0}
                              onPress={scale}
                              testID={`${testID}-scale`}
                            />
                            <Text role="caption" color="mutedForeground">
                              {t('formulator.builder.scaleHint')}
                            </Text>
                          </View>
                        ) : null}
                      </>
                    ) : draft.kind === 'CONCENTRATE_TEMPLATE' ? (
                      <Composition
                        dmOfMix={dmPctOfAsFed(math)}
                        cpOfDm={pctOfDm(math.totals, 'cp')}
                        meOfDm={math.totals.dm > 0 ? Math.round((math.totals.me / math.totals.dm) * 100) / 100 : null}
                        costPerKg={math.asFedKg > 0 ? Math.round((math.costTk / math.asFedKg) * 100) / 100 : null}
                        testID={`${testID}-composition`}
                      />
                    ) : null}
                  </View>
                ) : null}
              </>
            )}
          </KeyboardScrollView>

          <View
            testID={`${testID}-footer`}
            style={{ flexDirection: 'row', gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}
          >
            <View style={{ flex: 1 }}>
              <Button label={t('common.cancel')} variant="secondary" size="lg" disabled={submitting} onPress={onClose} testID={`${testID}-cancel`} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t('formulator.builder.save')} variant="primary" size="lg" loading={submitting} disabled={loading} onPress={() => void submit()} testID={`${testID}-save`} />
            </View>
          </View>
        </View>
      </SheetModal>

      <FeedItemPickerSheet visible={visible && pickerOpen} selectedIds={selectedIds} onToggle={toggleItem} onClose={() => setPickerOpen(false)} />
      <AnimalPickerModal
        visible={visible && cowOpen}
        mode="single"
        title={t('formulator.builder.target.pickCow')}
        onClose={() => setCowOpen(false)}
        onConfirm={(selected) => {
          const cow = selected[0];
          if (cow) setTarget({ mode: 'cow', cattleId: cow.id, label: cattleTitle(cow) });
          setCowOpen(false);
        }}
      />
    </>
  );
}

function Stat({ label, value, digits, format }: { label: string; value: number; digits: number; format: (n: number) => string }) {
  return (
    <View style={{ minWidth: 96, gap: 2 }}>
      <Text role="caption" color="mutedForeground">
        {label}
      </Text>
      <AnimatedNumber value={value} digits={digits} format={format} role="title" color="foreground" />
    </View>
  );
}

function Composition({
  dmOfMix,
  cpOfDm,
  meOfDm,
  costPerKg,
  testID,
}: {
  dmOfMix: number | null;
  cpOfDm: number | null;
  meOfDm: number | null;
  costPerKg: number | null;
  testID: string;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const items: Array<[string, string]> = [];
  if (dmOfMix !== null) items.push([t('formulator.comp.dmOfMix'), `${format.numberSafe(dmOfMix, { fractionDigits: 1 })}%`]);
  if (cpOfDm !== null) items.push([t('formulator.comp.cpOfDm'), `${format.numberSafe(cpOfDm, { fractionDigits: 1 })}%`]);
  if (meOfDm !== null) items.push([t('formulator.comp.meOfDm'), `${format.numberSafe(meOfDm, { fractionDigits: 2 })} ${t('formulator.unit.mj')}`]);
  if (costPerKg !== null) items.push([t('formulator.comp.costPerKg'), format.moneySafe(costPerKg)]);
  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.md, overflow: 'hidden' }}>
      {items.map(([label, value], i) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}: ${value}`}
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            gap: tokens.spacing.sm,
            padding: tokens.spacing.sm,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: colors.border,
            backgroundColor: colors.card,
          }}
        >
          <Text role="label" color="mutedForeground" style={{ flex: 1 }}>
            {label}
          </Text>
          <Text role="label" color="foreground" style={{ fontWeight: '700' }}>
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}
