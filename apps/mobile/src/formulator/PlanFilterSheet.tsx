/**
 * Feed plans filter sheet (T-20261227-galib-09): whether archived plans are listed next to the active ones. Same anatomy as
 * the Tasks and Milk filter sheets (draft state, pinned Reset + Apply), opened by the icon-only filter button. No shadows.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';

export interface PlanFilterSheetProps {
  visible: boolean;
  includeArchived: boolean;
  onApply: (includeArchived: boolean) => void;
  onClose: () => void;
}

export function PlanFilterSheet({ visible, includeArchived, onApply, onClose }: PlanFilterSheetProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const [draft, setDraft] = useState(includeArchived);

  useEffect(() => {
    if (visible) setDraft(includeArchived);
  }, [visible, includeArchived]);

  const finish = (next: boolean) => {
    onApply(next);
    onClose();
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="plans-filter-sheet">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <SheetTitle>{t('formulator.plans.filter.title')}</SheetTitle>
        </View>
        <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" onPress={onClose} testID="plans-filter-close" />
      </View>
      <View style={{ gap: tokens.spacing.xs }}>
        <Text role="label" color="foreground" style={{ fontWeight: '600' }}>
          {t('formulator.plans.filter.show')}
        </Text>
        <ChipGroup accessibilityLabel={t('formulator.plans.filter.show')}>
          <Chip label={t('formulator.plans.filter.active')} selected={!draft} onPress={() => setDraft(false)} testID="plans-filter-active" />
          <Chip label={t('formulator.plans.filter.withArchived')} selected={draft} onPress={() => setDraft(true)} testID="plans-filter-archived" />
        </ChipGroup>
      </View>
      <View
        testID="plans-filter-footer"
        style={{ flexDirection: 'row', gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}
      >
        <View style={{ flex: 1 }}>
          <Button label={t('tasks.filter.reset')} variant="secondary" size="lg" onPress={() => finish(false)} testID="plans-filter-reset" />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('tasks.filter.apply')} variant="primary" size="lg" onPress={() => finish(draft)} testID="plans-filter-apply" />
        </View>
      </View>
    </SheetModal>
  );
}
