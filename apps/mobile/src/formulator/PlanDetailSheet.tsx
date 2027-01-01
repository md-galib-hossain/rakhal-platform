/**
 * Plan detail (T-20261222-galib-11): what a feed plan feeds, where it is applied, and how it fits an average animal (the
 * server's preview, same grid as the recipe builder). Actions: Apply and Edit (`feed.update`), Archive (`feed.delete`); the
 * server is the real gate, the buttons only follow `can()`. An archived plan is read-only. Archiving a plan that is applied
 * is a 409: the sheet then offers "Remove and archive" (`removeAssignments=true`), so the owner decides, never a silent
 * detach. The plan comes from the list row (it already carries its lines); the list reloads after every change. Online only.
 */
import { useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { ApiError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { ApplyPlanSheet } from './ApplyPlanSheet.tsx';
import { FitGrid } from './FitGrid.tsx';
import { PlanEditorSheet } from './PlanEditorSheet.tsx';
import { DEFAULT_REFERENCE, draftFromPlan, isApplied, type PlanRow } from './plans-model.ts';
import { usePlanPreview } from './usePlanPreview.ts';
import { SkeletonBlock, SkeletonGroup } from '../components/display/Skeleton.tsx';

export interface PlanDetailSheetProps {
  plan: PlanRow | null;
  onClose: () => void;
  /** The list should reload: the plan was edited, applied or archived. */
  onChanged: () => void;
  testID?: string;
}

export function PlanDetailSheet({ plan, onClose, onChanged, testID = 'plan-detail' }: PlanDetailSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const toast = useToast();

  const [editOpen, setEditOpen] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const busy = useRef(false);
  const didApply = useRef(false);

  const canUpdate = can(permissions, 'feed.update');
  const canDelete = can(permissions, 'feed.delete');
  const lines = useMemo(() => (plan ? draftFromPlan(plan).lines : []), [plan]);
  // Lines whose feed or recipe no longer exists are left out of the fit: say so instead of looking complete.
  const droppedLines = plan ? plan.lines.length - lines.length : 0;
  const preview = usePlanPreview(lines, DEFAULT_REFERENCE, plan !== null);

  const archive = async (removeAssignments: boolean) => {
    if (!plan || busy.current) return;
    busy.current = true;
    setArchiving(true);
    try {
      await client.delete(`/feed/plans/${encodeURIComponent(plan.id)}`, { query: removeAssignments ? { removeAssignments: true } : undefined });
      toast.show({ message: t('formulator.plans.archive.done'), tone: 'success', bottomOffset: 90 });
      setArchiveOpen(false);
      setRemoveOpen(false);
      onChanged();
      onClose();
    } catch (e) {
      if (!removeAssignments && e instanceof ApiError && e.status === 409) {
        // Applied somewhere: ask before taking it off the animals.
        setArchiveOpen(false);
        setRemoveOpen(true);
      } else {
        toast.show({ message: t('formulator.plans.archive.failed'), tone: 'error', bottomOffset: 90 });
      }
    } finally {
      busy.current = false;
      setArchiving(false);
    }
  };

  const kg = (n: number) => format.numberSafe(n, { fractionDigits: 2 });
  const applied = plan ? isApplied(plan) : false;
  const showActions = plan !== null && plan.active && (canUpdate || canDelete);

  return (
    <>
      <SheetModal visible={plan !== null} onRequestClose={onClose} scrollable={false} heightFraction={0.9} testID={testID}>
        <View style={{ flex: 1, gap: tokens.spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SheetTitle>{plan?.name ?? ''}</SheetTitle>
            </View>
            <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" onPress={onClose} testID={`${testID}-close`} />
          </View>

          {plan ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
              {!plan.active ? (
                <StatusBadge tone="neutral" label={t('formulator.plans.status.archived')} testID={`${testID}-status`} />
              ) : (
                <StatusBadge tone={applied ? 'success' : 'neutral'} label={t(applied ? 'formulator.plans.status.applied' : 'formulator.plans.status.notApplied')} testID={`${testID}-status`} />
              )}
            </View>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}
            showsVerticalScrollIndicator={false}
            testID={`${testID}-body`}
          >
            {plan ? (
              <>
                {plan.notes ? (
                  <View style={{ gap: 2 }}>
                    <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                      {t('formulator.plans.detail.notes')}
                    </Text>
                    <Text role="body" color="mutedForeground" testID={`${testID}-notes`}>
                      {plan.notes}
                    </Text>
                  </View>
                ) : null}

                {applied ? (
                  <View style={{ gap: 2 }} testID={`${testID}-applied`}>
                    <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                      {t('formulator.plans.detail.appliedTitle')}
                    </Text>
                    <Text role="body" color="mutedForeground">
                      {[
                        t('formulator.plans.row.appliedTo', { cows: format.numberSafe(plan.appliedCows), groups: format.numberSafe(plan.appliedGroups) }),
                        plan.appliedHerd ? t('formulator.plans.row.herd') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                ) : null}

                <View style={{ gap: tokens.spacing.xs }}>
                  <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                    {t('formulator.plans.detail.lines')}
                  </Text>
                  {plan.lines.map((line) => (
                    <View
                      key={line.id}
                      accessible
                      accessibilityLabel={`${line.name}. ${line.lineType === 'PREPARED' ? `${t('formulator.plans.detail.recipe')}. ` : ''}${t('formulator.plans.detail.line', { kg: kg(line.kgPerDay) })}`}
                      testID={`${testID}-line-${line.id}`}
                      style={{ paddingVertical: tokens.spacing.xs + 2, gap: 2, borderBottomWidth: 1, borderBottomColor: colors.border }}
                    >
                      <Text role="body" color="foreground" style={{ fontWeight: '600' }}>
                        {line.name}
                      </Text>
                      <Text role="caption" color="mutedForeground">
                        {`${line.lineType === 'PREPARED' ? `${t('formulator.plans.detail.recipe')} · ` : ''}${t('formulator.plans.detail.line', { kg: kg(line.kgPerDay) })}`}
                      </Text>
                    </View>
                  ))}
                  <Text role="label" color="foreground" style={{ fontWeight: '700' }} testID={`${testID}-total`}>
                    {t('formulator.plans.detail.total', { kg: kg(plan.totalKgPerDay) })}
                  </Text>
                </View>

                <View style={{ gap: tokens.spacing.sm }}>
                  <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                    {t('formulator.plans.detail.fit')}
                  </Text>
                  <Text role="caption" color="mutedForeground">
                    {t('formulator.plans.detail.fitAverage', {
                      weight: format.numberSafe(550),
                      milk: format.numberSafe(20, { fractionDigits: 1 }),
                    })}
                  </Text>
                  {preview.status === 'error' ? (
                    <View style={{ gap: tokens.spacing.xs }}>
                      <Text role="caption" color="destructiveText" testID={`${testID}-fit-error`}>
                        {t('formulator.plans.detail.fitFailed')}
                      </Text>
                      <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={preview.retry} />
                    </View>
                  ) : preview.fit ? (
                    <>
                      <FitGrid rows={preview.fit.rows} testID={`${testID}-fit`} />
                      {!preview.fit.complete ? (
                        <Text role="caption" color="mutedForeground" testID={`${testID}-fit-incomplete`}>
                          {t('formulator.plans.detail.fitIncomplete')}
                        </Text>
                      ) : null}
                    </>
                  ) : preview.status === 'idle' ? (
                    <Text role="caption" color="mutedForeground" testID={`${testID}-fit-none`}>
                      {t('formulator.plans.detail.fitNone')}
                    </Text>
                  ) : (
                    <SkeletonGroup testID={`${testID}-fit-loading`}>
                      <View style={{ gap: tokens.spacing.sm }}>
                        <SkeletonBlock height={14} />
                        <SkeletonBlock height={14} />
                        <SkeletonBlock width="70%" height={14} />
                      </View>
                    </SkeletonGroup>
                  )}
                  {droppedLines > 0 && preview.fit ? (
                    <Text role="caption" color="mutedForeground" testID={`${testID}-fit-partial`}>
                      {t('formulator.plans.detail.fitPartial')}
                    </Text>
                  ) : null}
                </View>
              </>
            ) : null}
          </ScrollView>

          {showActions && plan ? (
            <View testID={`${testID}-footer`} style={{ gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
              {canUpdate ? <Button label={t('formulator.plans.apply.open')} variant="primary" size="lg" onPress={() => setApplyOpen(true)} testID={`${testID}-apply`} /> : null}
              <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                {canUpdate ? (
                  <View style={{ flex: 1, flexDirection: 'row' }}>
                    <Button label={t('formulator.plans.edit.open')} variant="secondary" size="lg" grow onPress={() => setEditOpen(true)} testID={`${testID}-edit`} />
                  </View>
                ) : null}
                {canDelete ? (
                  <View style={{ flex: 1, flexDirection: 'row' }}>
                    <Button label={t('formulator.plans.archive.open')} variant="secondary" size="lg" grow onPress={() => setArchiveOpen(true)} testID={`${testID}-archive`} />
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </SheetModal>

      <PlanEditorSheet
        visible={editOpen && plan !== null}
        plan={plan}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          onChanged();
          onClose();
        }}
      />
      <ApplyPlanSheet
        plan={applyOpen ? plan : null}
        onClose={() => {
          setApplyOpen(false);
          // The row behind this sheet is stale once a plan was applied: close it so the reloaded list is what shows.
          if (didApply.current) {
            didApply.current = false;
            onClose();
          }
        }}
        onApplied={() => {
          didApply.current = true;
          onChanged();
        }}
      />
      <ConfirmSheet
        visible={archiveOpen}
        title={t('formulator.plans.archive.title')}
        message={t('formulator.plans.archive.message', { name: plan?.name ?? '' })}
        confirmLabel={t('formulator.plans.archive.confirm')}
        tone="destructive"
        loading={archiving}
        onConfirm={() => void archive(false)}
        onCancel={() => setArchiveOpen(false)}
      />
      <ConfirmSheet
        visible={removeOpen}
        title={t('formulator.plans.archive.appliedTitle')}
        message={t('formulator.plans.archive.appliedMessage', { name: plan?.name ?? '' })}
        confirmLabel={t('formulator.plans.archive.removeConfirm')}
        tone="destructive"
        loading={archiving}
        onConfirm={() => void archive(true)}
        onCancel={() => setRemoveOpen(false)}
      />
    </>
  );
}
