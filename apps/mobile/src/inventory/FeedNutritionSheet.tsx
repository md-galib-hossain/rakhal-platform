/**
 * Edit nutrition (ADR-026): a separate action on a feed item. Sends the complete profile; the server appends a new
 * immutable profile and repoints the item, stock is untouched. Restocking never asks for nutrition again.
 * Online-only (ADR-006 D6); offline disables Save with the note.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import {
  EMPTY_NUTRITION,
  OPTIONAL_NUTRIENTS,
  buildNutritionPatch,
  medicineErrorMessage,
  validateNutrition,
  type FeedErrors,
} from './feed-equip-write-model.ts';
import type { FeedNutrition, FeedRow, NutrientKey } from './inventory-model.ts';
import { NutritionFields } from './NutritionFields.tsx';

export interface FeedNutritionSheetProps {
  visible: boolean;
  row: FeedRow | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function FeedNutritionSheet({ visible, row, onClose, onSuccess }: FeedNutritionSheetProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const offline = useSync().snapshot.state === 'offline';
  const bodyRef = useRef<ScrollViewInstance>(null);
  const guard = useRef(false);
  const [nutrition, setNutrition] = useState<FeedNutrition>(EMPTY_NUTRITION);
  const [errors, setErrors] = useState<FeedErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setNutrition(row?.nutrition ?? EMPTY_NUTRITION);
    setErrors({});
    setFormError(null);
  }, [visible, row]);

  const change = useCallback((key: NutrientKey, value: number | null) => {
    setNutrition((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  }, []);

  const submit = async () => {
    if (guard.current || !row) return;
    const errs = validateNutrition(nutrition, t);
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setFormError(t('inventory.form.fixErrors'));
      bodyRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.patch(`/inventory/feed-items/${row.id}`, buildNutritionPatch(nutrition));
      onSuccess(t('inventory.nutri.saved'));
    } catch (error) {
      setFormError(medicineErrorMessage(error, { conflict: t('inventory.form.conflict'), fallback: t('inventory.nutri.failed') }));
    } finally {
      guard.current = false;
      setSubmitting(false);
    }
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-nutrition-form" heightFraction={0.92} scrollable={false}>
      <View style={{ flex: 1, gap: tokens.spacing.md }}>
        <SheetTitle>{t('inventory.nutri.editTitle')}</SheetTitle>
        <Text role="caption" color="mutedForeground">
          {row?.name ?? ''} · {t('inventory.nutri.editHint')}
        </Text>
        {formError ? (
          <Text role="label" color="destructiveText" testID="inventory-nutrition-form-error">
            {formError}
          </Text>
        ) : null}
        <ScrollView
          ref={bodyRef}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 4, paddingBottom: tokens.spacing.lg }}
          keyboardShouldPersistTaps="handled"
        >
          <NutritionFields
            value={nutrition}
            onChange={change}
            errors={errors}
            initiallyOpen={OPTIONAL_NUTRIENTS.some((k) => row?.nutrition?.[k] != null)}
            testIDPrefix="inventory-nutrition"
          />
        </ScrollView>
        <View style={{ gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
          {offline ? (
            <Text role="caption" color="warningText" testID="inventory-nutrition-form-offline-note">
              {t('inventory.form.offlineDisabled')}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Button label={t('inventory.form.cancel')} variant="secondary" size="lg" onPress={onClose} testID="inventory-nutrition-form-cancel" />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={submitting ? t('inventory.form.saving') : t('inventory.form.save')} variant="primary" size="lg" loading={submitting} disabled={offline} onPress={() => void submit()} testID="inventory-nutrition-form-save" />
            </View>
          </View>
        </View>
      </View>
    </SheetModal>
  );
}
