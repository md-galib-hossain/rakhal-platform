/**
 * Shared sheet pieces for the medicine write flows (T-20261207-galib-04): a single-select
 * OptionPickerSheet (enum chips — type/category, per the ChipGroup pattern in CattleFilterSheet),
 * a UnitPickerSheet (rows from GET /inventory/units, symbol + name + dimension, never free text),
 * and the SelectRow trigger styled like the Animal page's picker rows. All SheetModal-based,
 * 48dp targets, zero shadows (ADR-007).
 */
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { FieldMessages } from '../components/forms/field-parts.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { SearchIcon } from '../cattle/CattleIcons.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { filterIngredients, ingredientLabel, type IngredientOption } from './feed-equip-write-model.ts';
import { FEED_CLASS_KEYS } from './inventory-model.ts';
import type { UnitOption } from './medicine-write-model.ts';

/* ------------------------------------------------------------------ select trigger row */

export interface SelectRowProps {
  label: string;
  value: string | null;
  placeholder: string;
  error?: string;
  /**
   * Muted one-line hint under the row (T-20261208-galib-08) — informational, never an error tone.
   * Rendered through FieldMessages so tests can query testID="field-hint".
   */
  hint?: string;
  /**
   * Locked look (T-20261208-galib-08): disabled press surface (presses ignored,
   * accessibilityState.disabled) on the muted fill, no chevron — the field cannot open a picker
   * yet (e.g. canister/goblet need a tank first). Not an error style.
   */
  locked?: boolean;
  onPress: () => void;
  testID: string;
}

/** Field-style trigger (label above, bordered value line, chevron) — same feel as TextField. */
export function SelectRow({ label, value, placeholder, error, hint, locked = false, onPress, testID }: SelectRowProps) {
  const { colors, tokens } = useTheme();
  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <Text role="label" color="mutedForeground">
        {label}
      </Text>
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={label}
        pressedStyle="overlay"
        disabled={locked}
        onPress={onPress}
        testID={testID}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.spacing.sm,
          minHeight: tokens.touchTarget.min,
          paddingHorizontal: tokens.spacing.sm,
          borderRadius: tokens.radius.md,
          borderWidth: 1,
          borderColor: error ? colors.destructive : colors.border,
          backgroundColor: locked ? colors.muted : colors.card,
        }}
      >
        <Text role="body" color={value && !locked ? 'foreground' : 'mutedForeground'} style={{ flex: 1 }} numberOfLines={2}>
          {value ?? placeholder}
        </Text>
        {locked ? null : <Glyph name="chevronRight" size={16} color="mutedForeground" />}
      </PressableSurface>
      {error ? (
        <Text role="caption" color="destructiveText">
          {error}
        </Text>
      ) : null}
      <FieldMessages hint={hint} />
    </View>
  );
}

/* ------------------------------------------------------------------ option picker (chips) */

export interface PickerOption {
  value: string;
  label: string;
}

export interface OptionPickerSheetProps {
  visible: boolean;
  title: string;
  options: readonly PickerOption[];
  value: string;
  onSelect: (value: string) => void;
  onClose: () => void;
  testID: string;
}

export function OptionPickerSheet({ visible, title, options, value, onSelect, onClose, testID }: OptionPickerSheetProps) {
  const { t } = useLocale();
  const { tokens } = useTheme();
  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID={testID}>
      <View style={{ gap: tokens.spacing.lg }}>
        <SheetTitle>{title}</SheetTitle>
        <ChipGroup accessibilityLabel={title}>
          {options.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={value === option.value}
              onPress={() => {
                onSelect(option.value);
                onClose();
              }}
              testID={`${testID}-${option.value}`}
            />
          ))}
        </ChipGroup>
        <Button label={t('inventory.form.cancel')} variant="secondary" size="md" onPress={onClose} testID={`${testID}-cancel`} />
      </View>
    </SheetModal>
  );
}

/* ------------------------------------------------------------------ unit picker (rows) */

export interface IngredientPickerSheetProps {
  visible: boolean;
  title: string;
  loading: boolean;
  items: readonly IngredientOption[];
  emptyLabel: string;
  loadingLabel: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export function IngredientPickerSheet({
  visible,
  title,
  loading,
  items,
  emptyLabel,
  loadingLabel,
  onSelect,
  onClose,
}: IngredientPickerSheetProps) {
  const { colors, tokens } = useTheme();
  const { t, locale } = useLocale();
  const [term, setTerm] = useState('');
  const shown = filterIngredients(items, term);
  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-ingredient-picker">
      <View style={{ gap: tokens.spacing.md }}>
        <SheetTitle>{title}</SheetTitle>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: tokens.spacing.xs,
            minHeight: tokens.touchTarget.min,
            paddingHorizontal: tokens.spacing.sm,
            borderRadius: tokens.radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
          }}
        >
          <SearchIcon size={16} color={colors.mutedForeground} />
          <TextInput
            testID="inventory-ingredient-search"
            value={term}
            onChangeText={setTerm}
            placeholder={t('inventory.form.ingredientSearch')}
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ flex: 1, color: colors.foreground, fontSize: 13, paddingVertical: tokens.spacing.xs }}
          />
        </View>
        {loading ? (
          <Text role="body" color="mutedForeground" testID="inventory-ingredient-loading">
            {loadingLabel}
          </Text>
        ) : shown.length === 0 ? (
          <Text role="body" color="mutedForeground" testID="inventory-ingredient-empty">
            {emptyLabel}
          </Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {shown.slice(0, 60).map((option) => (
              <PressableSurface
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={ingredientLabel(option, locale)}
                pressedStyle="overlay"
                onPress={() => {
                  onSelect(option.id);
                  onClose();
                }}
                testID={`inventory-ingredient-${option.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: tokens.spacing.md,
                  minHeight: tokens.touchTarget.min,
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                }}
              >
                <Text role="label" weight="semibold" color="foreground" style={{ flex: 1 }}>
                  {ingredientLabel(option, locale)}
                </Text>
                {option.feedClass ? (
                  <Text role="caption" color="mutedForeground">
                    {t(FEED_CLASS_KEYS[option.feedClass] ?? FEED_CLASS_KEYS['OTHER']!)}
                  </Text>
                ) : null}
              </PressableSurface>
            ))}
          </View>
        )}
      </View>
    </SheetModal>
  );
}

export interface UnitPickerSheetProps {
  visible: boolean;
  title: string;
  loading: boolean;
  units: readonly UnitOption[];
  emptyLabel: string;
  loadingLabel: string;
  onSelect: (unit: UnitOption) => void;
  onClose: () => void;
}

export function UnitPickerSheet({ visible, title, loading, units, emptyLabel, loadingLabel, onSelect, onClose }: UnitPickerSheetProps) {
  const { colors, tokens } = useTheme();
  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="inventory-unit-picker">
      <View style={{ gap: tokens.spacing.md }}>
        <SheetTitle>{title}</SheetTitle>
        {loading ? (
          <Text role="body" color="mutedForeground" testID="inventory-unit-loading">
            {loadingLabel}
          </Text>
        ) : units.length === 0 ? (
          <Text role="body" color="mutedForeground" testID="inventory-unit-empty">
            {emptyLabel}
          </Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {units.map((unit) => (
              <PressableSurface
                key={unit.id}
                accessibilityRole="button"
                accessibilityLabel={`${unit.symbol} — ${unit.name}`}
                pressedStyle="overlay"
                onPress={() => {
                  onSelect(unit);
                  onClose();
                }}
                testID={`inventory-unit-${unit.id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: tokens.spacing.md,
                  minHeight: tokens.touchTarget.min,
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                }}
              >
                <Text role="title" weight="semibold" color="foreground">
                  {unit.symbol}
                </Text>
                <Text role="label" color="mutedForeground" style={{ flex: 1 }} numberOfLines={2}>
                  {unit.name}
                </Text>
                <Text role="caption" color="mutedForeground">
                  {unit.dimension}
                </Text>
              </PressableSurface>
            ))}
          </View>
        )}
      </View>
    </SheetModal>
  );
}

/* ------------------------------------------------------------------ simple list picker */

export interface ListPickItem {
  id: string;
  label: string;
}

export interface ListPickerSheetProps {
  visible: boolean;
  title: string;
  items: readonly ListPickItem[];
  /** When set, a first row with this label selects the empty id '' (e.g. 'No tank'). */
  noneLabel: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
  testID: string;
}

export function ListPickerSheet({ visible, title, items, noneLabel, onSelect, onClose, testID }: ListPickerSheetProps) {
  const { colors, tokens } = useTheme();
  const rows: ListPickItem[] = noneLabel !== null ? [{ id: '', label: noneLabel }, ...items] : [...items];
  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID={testID}>
      <View style={{ gap: tokens.spacing.md }}>
        <SheetTitle>{title}</SheetTitle>
        {rows.length === 0 ? (
          <Text role="body" color="mutedForeground" testID={testID + '-empty'}>
            {title}
          </Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {rows.map((row) => (
              <PressableSurface
                key={row.id || 'none'}
                accessibilityRole="button"
                accessibilityLabel={row.label}
                pressedStyle="overlay"
                onPress={() => {
                  onSelect(row.id);
                  onClose();
                }}
                testID={row.id ? testID + '-' + row.id : testID + '-none'}
                style={{
                  minHeight: tokens.touchTarget.min,
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  justifyContent: 'center',
                }}
              >
                <Text role="label" weight="semibold" color="foreground">
                  {row.label}
                </Text>
              </PressableSurface>
            ))}
          </View>
        )}
      </View>
    </SheetModal>
  );
}
