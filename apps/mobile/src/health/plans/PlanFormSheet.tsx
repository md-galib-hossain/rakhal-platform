/**
 * Create or edit a health plan (web 3-step wizard, here one scrolling form with a pinned footer). Every medicine step
 * takes an inventory medicine; the server checks the dose unit. Online only.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { ConfirmSheet } from '../../components/feedback/ConfirmSheet.tsx';
import { TextField } from '../../components/forms/TextField.tsx';
import { Glyph } from '../../components/internal/Glyph.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { useFormat } from '../../i18n/useFormat.ts';
import { can } from '../../permissions/can.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { FieldHeader, PurchasingSheetFrame } from '../../purchasing/PurchasingSheetFrame.tsx';
import { Choice, FieldError, useOffline, useWriteError } from '../action-common.tsx';
import { compatibleUnits, parseUnits, type Unit } from '../case-actions-model.ts';
import { CONDITIONS, CONDITION_KEYS } from '../health-model.ts';
import { MedicinePickerSheet } from '../MedicinePickerSheet.tsx';
import {
  CATEGORIES,
  CATEGORY_KEYS,
  draftErrors,
  draftFrom,
  emptyDraft,
  isDraftValid,
  isMedicineStep,
  newDraftStep,
  planBody,
  type DraftStep,
  type HealthPlan,
  type PlanDraft,
} from './plans-model.ts';

export function PlanFormSheet({ plan, onClose, onSaved }: { plan: HealthPlan | null; onClose: () => void; onSaved: (message: string) => void }) {
  const { client, permissions } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const offline = useOffline();
  const writeError = useWriteError();
  const canPick = can(permissions, 'inventory.read');

  const [draft, setDraft] = useState<PlanDraft>(() => (plan ? draftFrom(plan) : emptyDraft()));
  const [units, setUnits] = useState<Unit[]>([]);
  const [unitsFailed, setUnitsFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const nextKey = useRef(1000);
  // Synchronous guard: two taps in one frame must save once.
  const saving = useRef(false);

  useEffect(() => {
    let active = true;
    client
      .get<unknown>('/inventory/units')
      .then((res) => {
        if (active) setUnits(parseUnits(res.data));
      })
      .catch(() => {
        if (active) setUnitsFailed(true);
      });
    return () => {
      active = false;
    };
  }, [client]);

  const change = (next: Partial<PlanDraft>) => {
    setDirty(true);
    setDraft((d) => ({ ...d, ...next }));
  };
  const changeStep = (key: number, next: Partial<DraftStep>) => {
    setDirty(true);
    setDraft((d) => ({ ...d, steps: d.steps.map((s) => (s.key === key ? { ...s, ...next } : s)) }));
  };
  const close = () => (dirty ? setLeaving(true) : onClose());

  const save = async () => {
    if (saving.current) return;
    setTried(true);
    if (!isDraftValid(draft)) {
      setError(t('healthPlans.error.form'));
      return;
    }
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      const body = planBody(draft, plan !== null);
      if (plan) await client.patch(`/health/plans/${encodeURIComponent(plan.id)}`, body);
      else await client.post('/health/plans', body);
      onSaved(t(plan ? 'healthPlans.updated' : 'healthPlans.created'));
    } catch (e) {
      setError(writeError(e));
      saving.current = false;
      setBusy(false);
    }
  };

  const errors = draftErrors(draft);
  const shown = (key: MessageKey | null) => (tried && key ? t(key) : undefined);

  return (
    <>
      <PurchasingSheetFrame
        visible
        title={t(plan ? 'healthPlans.form.editTitle' : 'healthPlans.form.newTitle')}
        onClose={close}
        busy={busy}
        error={error}
        notice={offline ? t('health.action.offline') : !canPick || unitsFailed ? t('healthPlans.form.noInventory') : null}
        actions={[
          {
            label: t(plan ? 'healthPlans.form.save' : 'healthPlans.form.create'),
            onPress: () => void save(),
            loading: busy,
            disabled: offline || !canPick,
            testID: 'plan-form-save',
          },
        ]}
        testID="plan-form"
      >
        <Choice
          label={t('healthPlans.form.category')}
          required
          options={CATEGORIES.map((c) => ({ value: c, label: t(CATEGORY_KEYS[c]) }))}
          value={draft.category}
          onChange={(category) => change({ category })}
          testID="plan-form-category"
        />
        <TextField
          label={`${t('healthPlans.form.name')} *`}
          accessibilityName={t('healthPlans.form.name')}
          value={draft.name}
          onChangeText={(name) => change({ name })}
          maxLength={120}
          error={shown(errors.name)}
          testID="plan-form-name"
        />
        <TextField
          label={`${t('healthPlans.form.days')} *`}
          accessibilityName={t('healthPlans.form.days')}
          value={draft.days}
          onChangeText={(days) => change({ days })}
          keyboardType="number-pad"
          error={shown(errors.days)}
          testID="plan-form-days"
        />
        <TextField
          label={t('healthPlans.form.description')}
          value={draft.description}
          onChangeText={(description) => change({ description })}
          maxLength={500}
          multiline
          optional
          testID="plan-form-description"
        />
        {draft.category === 'TREATMENT' ? (
          <Choice
            label={t('health.field.condition')}
            options={[
              { value: 'NONE', label: t('healthPlans.form.anyCondition') },
              ...CONDITIONS.map((c) => ({ value: c as string, label: t(CONDITION_KEYS[c]) })),
            ]}
            value={draft.condition ?? 'NONE'}
            onChange={(c) => change({ condition: c === 'NONE' ? null : c })}
            testID="plan-form-condition"
          />
        ) : null}

        {draft.steps.map((step, index) => {
          const n = format.numberSafe(index + 1);
          const problem = tried ? errors.steps[index] : null;
          const options = compatibleUnits(units, step.stockUnitId);
          return (
            <View
              key={step.key}
              testID={`plan-form-step-${index}`}
              style={{
                gap: tokens.spacing.sm,
                padding: tokens.spacing.md,
                borderRadius: tokens.radius.lg,
                borderWidth: 1,
                borderColor: problem ? colors.destructive : colors.border,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
                <Text role="label" weight="semibold" style={{ flex: 1 }} accessibilityRole="header">
                  {t('healthPlans.form.stepN', { n })}
                </Text>
                {draft.steps.length > 1 ? (
                  <Button
                    label={t('health.treat.remove')}
                    accessibilityLabel={t('healthPlans.form.removeStepN', { n })}
                    variant="ghost"
                    size="md"
                    fullWidth={false}
                    disabled={busy}
                    onPress={() => change({ steps: draft.steps.filter((s) => s.key !== step.key) })}
                    testID={`plan-form-remove-${index}`}
                  />
                ) : null}
              </View>
              {!isMedicineStep(step) ? (
                <Text role="label" color="mutedForeground">
                  {t('healthPlans.form.otherStep', { day: format.numberSafe(Number(step.day)), title: step.medicineName })}
                </Text>
              ) : (
                <>
                  <TextField
                    label={`${t('healthPlans.form.day')} *`}
                    accessibilityName={t('healthPlans.form.day')}
                    value={step.day}
                    onChangeText={(day) => changeStep(step.key, { day })}
                    keyboardType="number-pad"
                    testID={`plan-form-day-${index}`}
                  />
                  <View style={{ gap: tokens.spacing.xs }}>
                    <FieldHeader label={t('health.treat.medicine')} required />
                    <PressableSurface
                      accessibilityRole="button"
                      accessibilityLabel={step.medicineId ? step.medicineName : t('health.treat.pickMedicine')}
                      pressedStyle="overlay"
                      disabled={busy || !canPick}
                      onPress={() => setPicking(step.key)}
                      testID={`plan-form-pick-${index}`}
                      style={{
                        minHeight: tokens.touchTarget.min,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: tokens.spacing.sm,
                        paddingHorizontal: tokens.spacing.md,
                        paddingVertical: tokens.spacing.sm,
                        borderRadius: tokens.radius.md,
                        borderWidth: 1,
                        borderColor: colors.inputBorder,
                      }}
                    >
                      <Text role="body" color={step.medicineId ? 'foreground' : 'mutedForeground'} style={{ flex: 1 }}>
                        {step.medicineId ? step.medicineName : t('health.treat.pickMedicine')}
                      </Text>
                      <Glyph name="chevronRight" size={16} color="mutedForeground" />
                    </PressableSurface>
                    {!step.medicineId && step.medicineName ? (
                      <Text role="caption" color="mutedForeground" testID={`plan-form-saved-${index}`}>
                        {t('healthPlans.form.savedAs', { name: step.medicineName })}
                      </Text>
                    ) : null}
                  </View>
                  <TextField
                    label={`${t('health.treat.dose')} *`}
                    accessibilityName={t('health.treat.dose')}
                    value={step.dose}
                    onChangeText={(dose) => changeStep(step.key, { dose })}
                    keyboardType="decimal-pad"
                    testID={`plan-form-dose-${index}`}
                  />
                  {options.length > 0 ? (
                    <Choice
                      label={t('health.treat.unit')}
                      required
                      options={options.map((u) => ({ value: u.id, label: u.symbol }))}
                      value={step.unitId || null}
                      onChange={(unitId) => changeStep(step.key, { unitId })}
                      testID={`plan-form-unit-${index}`}
                    />
                  ) : null}
                  <TextField
                    label={t('healthPlans.form.time')}
                    value={step.time}
                    onChangeText={(time) => changeStep(step.key, { time })}
                    keyboardType="numbers-and-punctuation"
                    hint={t('healthPlans.form.timeHint')}
                    optional
                    testID={`plan-form-time-${index}`}
                  />
                </>
              )}
              <FieldError message={problem ? t(problem) : null} testID={`plan-form-error-${index}`} />
            </View>
          );
        })}

        <Button
          label={t('healthPlans.form.addStep')}
          variant="secondary"
          size="md"
          leadingIcon="plus"
          disabled={busy}
          onPress={() => {
            const last = draft.steps[draft.steps.length - 1];
            nextKey.current += 1;
            change({ steps: [...draft.steps, newDraftStep(nextKey.current, (Number(last?.day) || 0) + 1)] });
          }}
          testID="plan-form-add"
        />
      </PurchasingSheetFrame>

      {/* Beside the form sheet, not inside its scroller (LESSONS 2026-12-23). */}
      <MedicinePickerSheet
        visible={picking !== null}
        onClose={() => setPicking(null)}
        onPick={(medicine) => {
          // A new medicine starts at its own stock unit: the previous unit may not convert.
          if (picking !== null) {
            changeStep(picking, {
              medicineId: medicine.id,
              medicineName: medicine.name,
              stockUnitId: medicine.unitId,
              unitId: medicine.unitId ?? '',
            });
          }
          setPicking(null);
        }}
      />
      <ConfirmSheet
        visible={leaving}
        title={t('healthPlans.form.discardTitle')}
        confirmLabel={t('healthPlans.form.discard')}
        tone="destructive"
        onConfirm={onClose}
        onCancel={() => setLeaving(false)}
      />
    </>
  );
}
