/**
 * Bottom-sheet unit picker for dose units (medicine/vaccination forms).
 * Replaces the old free-text dose-unit input: the list comes from the unit
 * catalogue (`GET /inventory/units`, normalized in useEventFormLookups) and is
 * grouped by dimension (WEIGHT / VOLUME / COUNT first, unknown last) like the
 * web unit picker. Selecting a row hands the unit **symbol** back to the host.
 *
 * ADR-007 compliant: no drop shadows, SheetModal + 1px borders + token fills,
 * rows >= 48dp, works in light/dark and at large font scales.
 */
import { View } from 'react-native';
import { IconButton } from '../actions/IconButton.tsx';
import { Glyph } from '../internal/Glyph.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../internal/SheetModal.tsx';
import { Text } from '../primitives/Text.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import type { UnitOption } from '../../cattle/workspace/event-form-lookups.ts';

export interface UnitPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Normalized unit catalogue; empty (e.g. offline) shows an empty message and keeps the host's current value. */
  units: UnitOption[];
  /** Currently selected symbol (preselected from the chosen medicine's unitSymbol). */
  value: string | null;
  /** Called with the picked unit symbol, then the sheet closes. */
  onSelect: (symbol: string) => void;
  title?: string;
  testID?: string;
}

/** Display order mirrors the web unit picker: WEIGHT first (what dose rows use), unknown last. */
const DIMENSION_ORDER: readonly string[] = ['WEIGHT', 'VOLUME', 'COUNT'];

const DIMENSION_LABEL_KEYS: Record<string, MessageKey> = {
  WEIGHT: 'picker.unit.dimensionWeight',
  VOLUME: 'picker.unit.dimensionVolume',
  COUNT: 'picker.unit.dimensionCount',
};

function groupUnits(units: UnitOption[]): { dimension: string | null; labelKey: MessageKey | null; options: UnitOption[] }[] {
  const groups: { dimension: string | null; labelKey: MessageKey | null; options: UnitOption[] }[] = [];
  for (const dimension of DIMENSION_ORDER) {
    const options = units.filter((u) => u.dimension === dimension);
    if (options.length > 0) {
      groups.push({ dimension, labelKey: DIMENSION_LABEL_KEYS[dimension] ?? null, options });
    }
  }
  const rest = units.filter((u) => u.dimension === null || !DIMENSION_ORDER.includes(u.dimension));
  if (rest.length > 0) groups.push({ dimension: null, labelKey: null, options: rest });
  return groups;
}

export function UnitPickerSheet({
  visible,
  onClose,
  units,
  value,
  onSelect,
  title,
  testID,
}: UnitPickerSheetProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const groups = groupUnits(units);

  const pick = (symbol: string) => {
    onSelect(symbol);
    onClose();
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID={testID ?? 'unit-picker-sheet'}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: tokens.spacing.xs,
        }}
      >
        <SheetTitle>{title ?? t('picker.unit.title')}</SheetTitle>
        <IconButton
          icon="close"
          accessibilityLabel={t('picker.close')}
          variant="ghost"
          size="md"
          onPress={onClose}
          testID="unit-picker-close"
        />
      </View>

      {units.length === 0 ? (
        <Text role="body" color="mutedForeground" testID="unit-picker-empty">
          {t('picker.unit.empty')}
        </Text>
      ) : (
        <View style={{ gap: tokens.spacing.sm }}>
          {groups.map((group) => (
            <View key={group.dimension ?? 'other'} style={{ gap: tokens.spacing.xs }}>
              {group.labelKey ? (
                <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
                  {t(group.labelKey)}
                </Text>
              ) : null}
              <View style={{ gap: tokens.spacing.xs }}>
                {group.options.map((unit) => {
                  const isSelected = unit.symbol === value;
                  return (
                    <PressableSurface
                      key={unit.symbol}
                      accessibilityRole="button"
                      accessibilityLabel={`${unit.symbol} — ${unit.name}`}
                      accessibilityState={{ selected: isSelected }}
                      pressedStyle="overlay"
                      testID={`unit-option-${unit.symbol}`}
                      onPress={() => pick(unit.symbol)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        minHeight: 48,
                        paddingHorizontal: tokens.spacing.md,
                        paddingVertical: tokens.spacing.xs,
                        borderRadius: tokens.radius.md,
                        borderWidth: 1,
                        borderColor: isSelected ? colors.primaryEdge : colors.border,
                        backgroundColor: isSelected ? colors.successTint : colors.card,
                        gap: tokens.spacing.sm,
                      }}
                    >
                      <Text
                        role="body"
                        style={{
                          fontWeight: isSelected ? '700' : '500',
                          color: isSelected ? colors.primaryText : colors.foreground,
                        }}
                        numberOfLines={1}
                      >
                        {`${unit.symbol} — ${unit.name}`}
                      </Text>
                      {isSelected ? <Glyph name="check" size={16} color="primaryText" /> : null}
                    </PressableSurface>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      )}
    </SheetModal>
  );
}
