/**
 * Inventory bottom sheets (T-20261206-galib-05): the icon-only filter entry opens
 * `InventoryFilterSheet` (single-select chip groups per category, live apply), and tapping any
 * card opens `InventoryDetailSheet` (label/value rows) — reusing `SheetModal`, the same sheet
 * pattern as `TimelineEventDetailSheet`. No new routes are added in this read-only slice.
 *
 * T-20261208-galib-04: medicine/feed/equipment get a "Stock status" chip section (In/Low/Out,
 * `?stock=`). Owner spec: THREE chips, no "All" chip — no selection already means all, and
 * re-tapping the selected chip clears it (`toggleOff`).
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import {
  EQUIPMENT_TYPE_OPTIONS,
  FEED_CLASS_OPTIONS,
  MEDICINE_CATEGORY_OPTIONS,
  MEDICINE_STATUS_OPTIONS,
  MILK_TANK_TYPE_OPTIONS,
  STOCK_STATUS_FILTER_OPTIONS,
  type InventoryCategoryKey,
  type SheetContent,
} from './inventory-model.ts';
import type { InventoryFilters } from './inventory-query.ts';

interface FilterSectionProps {
  title: string;
  options: readonly { value: string; labelKey: MessageKey }[];
  value: string;
  onSelect: (value: string) => void;
  /** No "All" chip: re-tapping the selected chip clears back to "no selection" (= all). */
  toggleOff?: boolean;
}

function FilterSection({ title, options, value, onSelect, toggleOff = false }: FilterSectionProps) {
  const { t } = useLocale();
  return (
    <View style={{ gap: spacing.sm }}>
      <Text role="label" weight="semibold" color="foreground">
        {title}
      </Text>
      <ChipGroup accessibilityLabel={title}>
        {options.map((option) => (
          <Chip
            key={option.value || 'all'}
            label={t(option.labelKey)}
            selected={value === option.value}
            onPress={() => onSelect(toggleOff && option.value === value ? '' : option.value)}
            testID={`inventory-filter-${title.replace(/\s+/g, '')}-${option.value || 'all'}`}
          />
        ))}
      </ChipGroup>
    </View>
  );
}

export interface InventoryFilterSheetProps {
  visible: boolean;
  category: InventoryCategoryKey;
  filters: InventoryFilters;
  onChange: (next: InventoryFilters) => void;
  onClose: () => void;
}

/** Options shown per category; each group applies live (the list refetches on change). */
export function InventoryFilterSheet({ visible, category, filters, onChange, onClose }: InventoryFilterSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  if (!visible) return null;

  const sections: FilterSectionProps[] = [];
  if (category === 'medicine') {
    sections.push({
      title: t('inventory.filters.status'),
      options: MEDICINE_STATUS_OPTIONS,
      value: filters.medicineStatus,
      onSelect: (v) => onChange({ ...filters, medicineStatus: v }),
    });
    sections.push({
      title: t('inventory.filters.category'),
      options: MEDICINE_CATEGORY_OPTIONS,
      value: filters.medicineCategory,
      onSelect: (v) => onChange({ ...filters, medicineCategory: v }),
    });
    sections.push({
      title: t('inventory.filters.stock'),
      options: STOCK_STATUS_FILTER_OPTIONS,
      value: filters.medicineStock,
      onSelect: (v) => onChange({ ...filters, medicineStock: v }),
      toggleOff: true,
    });
  } else if (category === 'feed') {
    sections.push({
      title: t('inventory.filters.feedClass'),
      options: FEED_CLASS_OPTIONS,
      value: filters.feedClass,
      onSelect: (v) => onChange({ ...filters, feedClass: v }),
    });
    sections.push({
      title: t('inventory.filters.stock'),
      options: STOCK_STATUS_FILTER_OPTIONS,
      value: filters.feedStock,
      onSelect: (v) => onChange({ ...filters, feedStock: v }),
      toggleOff: true,
    });
  } else if (category === 'equipment') {
    sections.push({
      title: t('inventory.filters.equipmentType'),
      options: EQUIPMENT_TYPE_OPTIONS,
      value: filters.equipmentType,
      onSelect: (v) => onChange({ ...filters, equipmentType: v }),
    });
    sections.push({
      title: t('inventory.filters.stock'),
      options: STOCK_STATUS_FILTER_OPTIONS,
      value: filters.equipmentStock,
      onSelect: (v) => onChange({ ...filters, equipmentStock: v }),
      toggleOff: true,
    });
  } else if (category === 'milk') {
    sections.push({
      title: t('inventory.filters.tankType'),
      options: MILK_TANK_TYPE_OPTIONS,
      value: filters.milkTankType,
      onSelect: (v) => onChange({ ...filters, milkTankType: v }),
    });
  }

  // '' is the clear sentinel in EVERY section (explicit "All" chip or toggle-off), so a section
  // is active exactly when its value is non-empty.
  const hasActive = sections.some((s) => s.value !== '');

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-filter-sheet">
      <View style={{ gap: tokens.spacing.lg }}>
        <SheetTitle>{t('inventory.filters.title')}</SheetTitle>
        {sections.map((section) => (
          <FilterSection key={section.title} {...section} />
        ))}
        <View style={{ gap: spacing.sm }}>
          {hasActive ? (
            <Button
              label={t('inventory.filters.clear')}
              variant="secondary"
              size="md"
              onPress={() =>
                onChange({
                  ...filters,
                  medicineStatus: category === 'medicine' ? '' : filters.medicineStatus,
                  medicineCategory: category === 'medicine' ? '' : filters.medicineCategory,
                  medicineStock: category === 'medicine' ? '' : filters.medicineStock,
                  feedClass: category === 'feed' ? '' : filters.feedClass,
                  feedStock: category === 'feed' ? '' : filters.feedStock,
                  equipmentType: category === 'equipment' ? '' : filters.equipmentType,
                  equipmentStock: category === 'equipment' ? '' : filters.equipmentStock,
                  milkTankType: category === 'milk' ? '' : filters.milkTankType,
                })
              }
              testID="inventory-filters-clear"
            />
          ) : null}
          <Button
            label={t('inventory.filters.done')}
            variant="primary"
            size="md"
            onPress={onClose}
            testID="inventory-filters-done"
          />
        </View>
      </View>
    </SheetModal>
  );
}

export interface InventoryDetailSheetProps {
  content: SheetContent | null;
  /** Optional action buttons (Edit / Adjust) rendered above the close button (T-20261207-galib-04). */
  actions?: ReactNode;
  onClose: () => void;
}

/** Card tap → every field that did not fit the card, as label/value rows (+ optional actions). */
export function InventoryDetailSheet({ content, actions, onClose }: InventoryDetailSheetProps) {
  const { t } = useLocale();
  const { colors } = useTheme();
  return (
    <SheetModal visible={content !== null} onRequestClose={onClose} testID="inventory-detail-sheet">
      {content ? (
        <View style={{ gap: spacing.md }}>
          <SheetTitle>{content.title}</SheetTitle>
          {content.subtitle ? (
            <Text role="label" color="mutedForeground">
              {content.subtitle}
            </Text>
          ) : null}
          <View
            style={{
              gap: spacing.sm,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.muted,
              padding: spacing.md,
            }}
          >
            {content.lines.map((line, index) => (
              <View
                key={`${line.label}-${index}`}
                testID={`inventory-detail-line-${index}`}
                style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}
              >
                <Text role="label" color="mutedForeground" style={{ flexShrink: 1 }}>
                  {line.label}
                </Text>
                <Text role="label" color="foreground" style={{ flexShrink: 1, textAlign: 'right' }}>
                  {line.value}
                </Text>
              </View>
            ))}
          </View>
          {actions ? <View style={{ gap: spacing.sm }}>{actions}</View> : null}
          <Button label={t('inventory.detail.close')} variant="secondary" size="md" onPress={onClose} testID="inventory-detail-close" />
        </View>
      ) : null}
    </SheetModal>
  );
}
