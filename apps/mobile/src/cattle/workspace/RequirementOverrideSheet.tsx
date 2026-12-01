/**
 * RequirementOverrideSheet: bottom-sheet editor for manual nutrition requirements.
 * Pre-fills the 12 editable nutrients + note, shows calculated benchmarks with per-field reset,
 * live-computes the 4 derived rows, validates, and submits PUT /feed/cattle/:id/requirement-override.
 * Strictly ADR-007 compliant (zero drop shadows, 1px borders, >= 48dp touch targets).
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { StatusBadge } from '../../components/display/StatusBadge.tsx';
import { useOptionalToast } from '../../components/feedback/Toast.tsx';
import { TextField } from '../../components/forms/TextField.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../../components/internal/SheetModal.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius, spacing } from '../../theme/tokens.ts';
import type { FeedRequirementProfile, RequirementOverrideRow } from '../cattle-detail-model.ts';
import { RotateCcwIcon } from '../CattleIcons.tsx';
import {
  asField,
  fmtNutrient,
  formDefaults,
  parseFormNumbers,
  PROFILE_SECTIONS,
  validateOverrideForm,
  type EditableKey,
  type ProfileFormValues,
} from './requirement-profile.ts';

export interface RequirementOverrideSheetProps {
  visible: boolean;
  cattleId: string;
  calculated: FeedRequirementProfile;
  baseRow: RequirementOverrideRow | null;
  resolvedRequirements: FeedRequirementProfile | null;
  initialNote?: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export function RequirementOverrideSheet({
  visible,
  cattleId,
  calculated,
  baseRow,
  resolvedRequirements,
  initialNote,
  onClose,
  onSaved,
}: RequirementOverrideSheetProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const { colors } = useTheme();
  const toast = useOptionalToast();

  const [values, setValues] = useState<ProfileFormValues>(() =>
    formDefaults(calculated, { row: baseRow, resolved: resolvedRequirements, note: initialNote }),
  );
  const [errors, setErrors] = useState<Partial<Record<EditableKey, MessageKey>>>({});
  const [submitting, setSubmitting] = useState(false);
  const wasVisible = useRef(false);

  useEffect(() => {
    if (visible && !wasVisible.current) {
      setValues(formDefaults(calculated, { row: baseRow, resolved: resolvedRequirements, note: initialNote }));
      setErrors({});
    }
    wasVisible.current = visible;
  }, [visible, calculated, baseRow, resolvedRequirements, initialNote]);

  const nums = parseFormNumbers(values);

  const handleChange = (key: EditableKey, text: string) => {
    setValues((prev) => ({ ...prev, [key]: text }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const handleSubmit = async () => {
    const nextErrors = validateOverrideForm(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      const parsedNums = parseFormNumbers(values);
      const trimmedNote = values.note.trim();
      await client.request('PUT', `/feed/cattle/${encodeURIComponent(cattleId)}/requirement-override`, {
        body: {
          dmKg: parsedNums.dmKg,
          cpKg: parsedNums.cpKg,
          meMj: parsedNums.meMj,
          ndfKg: parsedNums.ndfKg,
          ndfMaxKg: parsedNums.ndfMaxKg,
          adfKg: parsedNums.adfKg,
          fatKg: parsedNums.fatKg,
          tdnKg: parsedNums.tdnKg,
          calciumKg: parsedNums.calciumKg,
          phosphorusKg: parsedNums.phosphorusKg,
          rdpPct: parsedNums.rdpPct,
          rupPct: parsedNums.rupPct,
          ...(trimmedNote ? { note: trimmedNote } : {}),
        },
      });
      toast?.show({ message: t('cattle.workspace.feeding.form.savedToast') });
      onSaved();
      onClose();
    } catch {
      toast?.show({ message: t('cattle.workspace.feeding.genericError'), tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SheetModal
      visible={visible}
      onRequestClose={onClose}
      dismissable={!submitting}
      testID="requirement-override-sheet"
    >
      <View style={{ gap: spacing.lg }}>
        <SheetTitle>{t('cattle.workspace.feeding.form.title')}</SheetTitle>

        {PROFILE_SECTIONS.map((section) => (
          <View key={section.key} style={{ gap: spacing.sm }}>
            <Text role="caption" color="mutedForeground" style={{ fontWeight: '700', textTransform: 'uppercase' }}>
              {t(section.titleKey)}
            </Text>

            <View
              style={{
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
                padding: spacing.md,
                gap: spacing.md,
              }}
            >
              {section.rows.map((row) => {
                const label = t(row.labelKey);
                const calcVal = calculated[row.reqKey];

                if (row.kind === 'derived') {
                  const liveVal = row.live(nums, calculated);
                  return (
                    <View
                      key={row.reqKey}
                      testID={`override-derived-${row.reqKey}`}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: spacing.sm,
                        padding: spacing.sm,
                        borderRadius: radius.sm,
                        backgroundColor: colors.muted,
                        borderWidth: 1,
                        borderColor: colors.border,
                      }}
                    >
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text role="body" style={{ fontWeight: '600' }}>
                            {label} ({row.unit})
                          </Text>
                          <StatusBadge tone="neutral" label={t('cattle.workspace.feeding.derived')} />
                        </View>
                        <Text role="caption" color="mutedForeground">
                          {t('cattle.workspace.feeding.col.calculated')}: {fmtNutrient(calcVal)} {row.unit}
                        </Text>
                      </View>
                      <Text role="body" style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>
                        {liveVal !== null && Number.isFinite(liveVal) ? fmtNutrient(liveVal) : '—'}
                      </Text>
                    </View>
                  );
                }

                const changed = calcVal != null && values[row.formKey] !== asField(calcVal);
                const errKey = errors[row.formKey];

                return (
                  <View key={row.formKey} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs }}>
                    <View style={{ flex: 1 }}>
                      <TextField
                        testID={`override-input-${row.formKey}`}
                        label={label}
                        unit={row.unit}
                        value={values[row.formKey]}
                        onChangeText={(text) => handleChange(row.formKey, text)}
                        keyboardType="decimal-pad"
                        inputMode="decimal"
                        hint={`${t('cattle.workspace.feeding.col.calculated')}: ${fmtNutrient(calcVal)} ${row.unit}`}
                        error={errKey ? t(errKey) : undefined}
                        disabled={submitting}
                      />
                    </View>
                    <PressableSurface
                      testID={`override-reset-${row.formKey}`}
                      accessibilityRole="button"
                      accessibilityLabel={t('cattle.workspace.feeding.form.resetRow', { nutrient: label })}
                      disabled={!changed || calcVal == null || submitting}
                      pressedStyle="overlay"
                      onPress={() => {
                        if (calcVal != null) {
                          handleChange(row.formKey, asField(calcVal));
                        }
                      }}
                      style={{
                        marginTop: 26,
                        width: 48,
                        height: 48,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.muted,
                        alignItems: 'center',
                        justifyContent: 'center',
                        opacity: !changed || calcVal == null || submitting ? 0.35 : 1,
                      }}
                    >
                      <RotateCcwIcon size={16} color={colors.foreground} />
                    </PressableSurface>
                  </View>
                );
              })}
            </View>
          </View>
        ))}

        <TextField
          testID="override-input-note"
          label={t('cattle.workspace.feeding.form.note')}
          placeholder={t('cattle.workspace.feeding.form.notePlaceholder')}
          value={values.note}
          onChangeText={(text) => setValues((prev) => ({ ...prev, note: text }))}
          maxLength={300}
          optional
          disabled={submitting}
        />

        <View style={{ gap: spacing.sm }}>
          <Button
            testID="override-save-btn"
            variant="primary"
            size="lg"
            label={submitting ? t('cattle.workspace.feeding.form.saving') : t('cattle.workspace.feeding.form.save')}
            loading={submitting}
            onPress={() => {
              void handleSubmit();
            }}
          />
          <Button
            testID="override-cancel-btn"
            variant="secondary"
            size="md"
            label={t('common.cancel')}
            disabled={submitting}
            onPress={onClose}
          />
        </View>
      </View>
    </SheetModal>
  );
}
