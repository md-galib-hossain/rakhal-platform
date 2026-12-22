/**
 * Apply a plan (T-20261222-galib-11): to chosen cows, to one animal group, or to the whole herd. Sheet anatomy per LESSONS
 * 2026-12-16: fixed header, scrolling body, pinned footer (Cancel + Apply). Applying replaces the target's current plan in
 * one server transaction; the answer says which plans it replaced and whether cows left a group plan, shown on a done view
 * instead of a toast that disappears. A group overlap is a 409: the sheet says so plainly and keeps the choice. Needs
 * `feed.update` (the parent hides the button otherwise; the server is the real gate). Online only; the tap is guarded.
 */
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ApiError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useAnimalGroups } from '../cattle/useAnimalGroups.ts';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { AnimalPickerModal } from '../events/AnimalPickerModal.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  applyError,
  buildApplyBody,
  parseApplyResult,
  type ApplyResult,
  type ApplyTarget,
  type PlanRow,
} from './plans-model.ts';

export interface ApplyPlanSheetProps {
  plan: PlanRow | null;
  onClose: () => void;
  /** The plan was applied: the list should reload. */
  onApplied: () => void;
  testID?: string;
}

type Mode = ApplyTarget['mode'];

export function ApplyPlanSheet({ plan, onClose, onApplied, testID = 'plan-apply' }: ApplyPlanSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const groupList = useAnimalGroups();

  const [mode, setMode] = useState<Mode>('cows');
  const [cattleIds, setCattleIds] = useState<string[]>([]);
  const [groupId, setGroupId] = useState('');
  const [cowsOpen, setCowsOpen] = useState(false);
  const [herdConfirmOpen, setHerdConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const busy = useRef(false);

  const visible = plan !== null;
  // A fresh form every time the sheet opens.
  useEffect(() => {
    if (visible) {
      setMode('cows');
      setCattleIds([]);
      setGroupId('');
      setError(null);
      setResult(null);
      setHerdConfirmOpen(false);
      setSubmitting(false);
      busy.current = false;
    }
  }, [visible]);

  const target: ApplyTarget = mode === 'cows' ? { mode, cattleIds } : mode === 'group' ? { mode, groupId } : { mode };
  const problem = applyError(target);

  const submit = async () => {
    if (!plan || busy.current) return;
    if (problem !== null) {
      setError(t(problem === 'cows' ? 'formulator.plans.apply.error.cows' : 'formulator.plans.apply.error.group'));
      return;
    }
    busy.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const res = await client.post<unknown>(`/feed/plans/${encodeURIComponent(plan.id)}/apply`, buildApplyBody(target));
      setResult(parseApplyResult(res.data) ?? { assigned: 0, replaced: [], leftGroup: 0 });
      onApplied();
    } catch (e) {
      setError(t(e instanceof ApiError && e.status === 409 ? 'formulator.plans.apply.conflict' : 'formulator.plans.apply.failed'));
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <SheetModal visible={visible} onRequestClose={onClose} dismissable={!submitting} scrollable={false} heightFraction={0.7} testID={testID}>
        <View style={{ flex: 1, gap: tokens.spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SheetTitle>{t('formulator.plans.apply.title')}</SheetTitle>
            </View>
            <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" disabled={submitting} onPress={onClose} testID={`${testID}-close`} />
          </View>

          {result ? (
            <>
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: tokens.spacing.sm }} testID={`${testID}-done`}>
                <Text role="title" color="primaryText" accessibilityRole="header">
                  {t('formulator.plans.apply.done')}
                </Text>
                {result.replaced.length > 0 ? (
                  <Text role="body" color="foreground" testID={`${testID}-replaced`}>
                    {t('formulator.plans.apply.replaced', { names: result.replaced.join(', ') })}
                  </Text>
                ) : null}
                {result.leftGroup > 0 ? (
                  <Text role="body" color="warningText" testID={`${testID}-left-group`}>
                    {t('formulator.plans.apply.leftGroup')}
                  </Text>
                ) : null}
              </ScrollView>
              <View style={{ paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                <Button label={t('formulator.plans.apply.close')} variant="primary" size="lg" onPress={onClose} testID={`${testID}-done-close`} />
              </View>
            </>
          ) : (
            <>
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                testID={`${testID}-body`}
              >
                <Text role="body" color="mutedForeground">
                  {t('formulator.plans.apply.description', { name: plan?.name ?? '' })}
                </Text>
                {error ? (
                  <Text role="label" color="destructiveText" testID={`${testID}-error`}>
                    {error}
                  </Text>
                ) : null}
                <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                  {t('formulator.plans.apply.target')}
                </Text>
                <FilterChips
                  options={[
                    { key: 'cows', label: t('formulator.plans.apply.cows'), testID: `${testID}-mode-cows` },
                    { key: 'group', label: t('formulator.plans.apply.group'), testID: `${testID}-mode-group` },
                    { key: 'herd', label: t('formulator.plans.apply.herd'), testID: `${testID}-mode-herd` },
                  ]}
                  selected={mode}
                  onSelect={(m) => {
                    setMode(m);
                    setError(null);
                  }}
                  accessibilityLabel={t('formulator.plans.apply.target')}
                />
                {mode === 'cows' ? (
                  <View style={{ gap: tokens.spacing.xs }}>
                    <Button label={t('formulator.plans.apply.pickCows')} variant="secondary" size="md" onPress={() => setCowsOpen(true)} testID={`${testID}-pick-cows`} />
                    {cattleIds.length > 0 ? (
                      <Text role="caption" color="mutedForeground" testID={`${testID}-cows-chosen`}>
                        {t('formulator.plans.apply.cowsChosen', { count: format.numberSafe(cattleIds.length) })}
                      </Text>
                    ) : null}
                  </View>
                ) : mode === 'group' ? (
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
                          variant={groupId === g.id ? 'primary' : 'secondary'}
                          size="md"
                          onPress={() => setGroupId(g.id)}
                          testID={`${testID}-group-${g.id}`}
                        />
                      ))
                    )}
                  </View>
                ) : null}
              </ScrollView>
              <View style={{ flexDirection: 'row', gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }} testID={`${testID}-footer`}>
                <View style={{ flex: 1, flexDirection: 'row' }}>
                  <Button label={t('common.cancel')} variant="secondary" size="lg" grow disabled={submitting} onPress={onClose} testID={`${testID}-cancel`} />
                </View>
                <View style={{ flex: 1, flexDirection: 'row' }}>
                  <Button label={t('formulator.plans.apply.confirm')} variant="primary" size="lg" grow loading={submitting} onPress={() => (mode === 'herd' ? setHerdConfirmOpen(true) : void submit())} testID={`${testID}-confirm`} />
                </View>
              </View>
            </>
          )}
        </View>
      </SheetModal>

      <ConfirmSheet
        visible={herdConfirmOpen}
        title={t('formulator.plans.apply.herdConfirm.title')}
        message={t('formulator.plans.apply.herdConfirm.message', { name: plan?.name ?? '' })}
        confirmLabel={t('formulator.plans.apply.confirm')}
        tone="destructive"
        loading={submitting}
        onConfirm={() => {
          setHerdConfirmOpen(false);
          void submit();
        }}
        onCancel={() => setHerdConfirmOpen(false)}
      />
      <AnimalPickerModal
        visible={visible && cowsOpen}
        mode="multi"
        title={t('formulator.plans.apply.pickCows')}
        onClose={() => setCowsOpen(false)}
        onConfirm={(selected) => {
          setCattleIds(selected.map((c) => c.id));
          setError(null);
          setCowsOpen(false);
        }}
      />
    </>
  );
}
