/**
 * Bottom-sheet Date & Date Range Picker presentation.
 * Features:
 * - Built on SheetModal with backdrop scrim & slide animation
 * - Close button (✕) in header with touch target >= 48dp
 * - Embedded DateRangePicker calendar grid
 * - Localized date range preview
 * - Clear, Cancel and Apply action buttons
 * - ADR-007 compliant: no drop shadows, 1px border and token fills only
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { applyDigits, farmDayKey } from '@rakhal/domain';
import { Button } from '../actions/Button.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../internal/SheetModal.tsx';
import { Text } from '../primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { DateRangePicker, type DateRange, type PickerDayEntry } from './DateRangePicker.tsx';

export interface DatePickerSheetProps {
  visible: boolean;
  onClose: () => void;
  mode?: 'single' | 'range';
  /** Initial single date value ("YYYY-MM-DD") */
  value?: string | null;
  /** Initial date range */
  range?: DateRange;
  onConfirmSingle?: (date: string | null) => void;
  onConfirmRange?: (range: DateRange) => void;
  minDate?: string;
  maxDate?: string;
  title?: string;
  /** Optional entry status information per calendar day (e.g. missing entry red dots) */
  days?: PickerDayEntry[];
  /** Show time selector below calendar in single mode */
  showTime?: boolean;
  /** Initial hour (0-23) when showTime is true */
  hour?: number;
  /** Initial minute (0-59) when showTime is true */
  minute?: number;
  /** Callback when applying in single + showTime mode */
  onConfirmDateTime?: (date: string | null, hour: number, minute: number) => void;
  testID?: string;
}

const DEFAULT_RANGE: DateRange = Object.freeze({ startDate: null, endDate: null });

export function DatePickerSheet({
  visible,
  onClose,
  mode = 'range',
  value: initialValue = null,
  range: initialRange = DEFAULT_RANGE,
  onConfirmSingle,
  onConfirmRange,
  minDate,
  maxDate,
  title,
  days,
  showTime = false,
  hour: initialHour,
  minute: initialMinute,
  onConfirmDateTime,
  testID,
}: DatePickerSheetProps) {
  const { t, digits } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();

  const [selectedSingle, setSelectedSingle] = useState<string | null>(initialValue);
  const [selectedRange, setSelectedRange] = useState<DateRange>(initialRange);
  const [selectedHour, setSelectedHour] = useState<number>(() =>
    typeof initialHour === 'number' ? ((initialHour % 24) + 24) % 24 : new Date().getHours(),
  );
  const [selectedMinute, setSelectedMinute] = useState<number>(() =>
    typeof initialMinute === 'number' ? ((initialMinute % 60) + 60) % 60 : new Date().getMinutes(),
  );

  useEffect(() => {
    if (visible) {
      setSelectedSingle(initialValue);
      setSelectedRange(initialRange);
      const now = new Date();
      setSelectedHour(
        typeof initialHour === 'number' ? ((initialHour % 24) + 24) % 24 : now.getHours(),
      );
      setSelectedMinute(
        typeof initialMinute === 'number' ? ((initialMinute % 60) + 60) % 60 : now.getMinutes(),
      );
    }
  }, [visible, initialValue, initialRange.startDate, initialRange.endDate, initialHour, initialMinute]);

  const handleApply = () => {
    if (mode === 'single') {
      onConfirmSingle?.(selectedSingle);
      if (showTime) {
        onConfirmDateTime?.(selectedSingle, selectedHour, selectedMinute);
      }
    } else {
      onConfirmRange?.(selectedRange);
    }
    onClose();
  };

  const handleClear = () => {
    if (mode === 'single') {
      setSelectedSingle(null);
    } else {
      setSelectedRange({ startDate: null, endDate: null });
    }
  };

  const handleToday = () => {
    const today = farmDayKey(Date.now());
    if (mode === 'single') {
      setSelectedSingle(today);
    } else {
      setSelectedRange({ startDate: today, endDate: today });
    }
  };

  const sheetTitle = title ?? (mode === 'single' ? t('picker.singleDate') : t('picker.dateRange'));

  // Formatted date preview for selected dates
  const formatDatePreview = (dateKey: string | null) => {
    if (!dateKey) return null;
    const [y, m, d] = dateKey.split('-').map(Number);
    return format.dateSafe(new Date(Date.UTC(y, m - 1, d)));
  };

  const isPM = selectedHour >= 12;
  const hour12 = selectedHour % 12 === 0 ? 12 : selectedHour % 12;
  const hourStr = applyDigits(String(hour12).padStart(2, '0'), digits);
  const minuteStr = applyDigits(String(selectedMinute).padStart(2, '0'), digits);
  const periodStr = isPM ? t('picker.pm') : t('picker.am');
  const timePreview = `${hourStr}:${minuteStr} ${periodStr}`;

  const datePreview =
    mode === 'single'
      ? selectedSingle
        ? formatDatePreview(selectedSingle)
        : null
      : selectedRange.startDate && selectedRange.endDate
        ? `${formatDatePreview(selectedRange.startDate)} – ${formatDatePreview(selectedRange.endDate)}`
        : selectedRange.startDate
          ? `${formatDatePreview(selectedRange.startDate)} – ...`
          : null;

  const rangePreview =
    mode === 'single' && showTime
      ? datePreview
        ? `${datePreview} · ${timePreview}`
        : timePreview
      : datePreview;

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID={testID ?? 'date-picker-sheet'}>
      {/* Header with Title & Close (✕) Button */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: tokens.spacing.xs,
        }}
      >
        <SheetTitle>{sheetTitle}</SheetTitle>
        <IconButton
          icon="close"
          accessibilityLabel={t('picker.close')}
          variant="ghost"
          size="md"
          onPress={onClose}
          testID="picker-close"
        />
      </View>

      {/* Selected Date Summary Tag */}
      {rangePreview ? (
        <View
          testID="picker-preview"
          style={{
            alignSelf: 'flex-start',
            paddingVertical: tokens.spacing.xs,
          }}
        >
          <Text role="caption" color="mutedForeground">
            {rangePreview}
          </Text>
        </View>
      ) : null}

      {/* Calendar Grid */}
      <DateRangePicker
        mode={mode}
        value={selectedSingle}
        range={selectedRange}
        onChangeSingle={setSelectedSingle}
        onChangeRange={setSelectedRange}
        minDate={minDate}
        maxDate={maxDate}
        days={days}
        testID="sheet-calendar-grid"
      />

      {/* Compact Time Selector (single mode + showTime) */}
      {showTime && mode === 'single' ? (
        <View
          testID="picker-time-section"
          style={{
            marginTop: tokens.spacing.sm,
            padding: tokens.spacing.sm,
            borderRadius: tokens.radius.md,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            gap: tokens.spacing.xs,
          }}
        >
          <Text role="caption" color="mutedForeground" style={{ fontWeight: '600' }}>
            {t('picker.time')}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: tokens.spacing.xs,
            }}
          >
            {/* Hour stepper */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={`${t('picker.hour')} -`}
                pressedStyle="overlay"
                testID="picker-hour-minus"
                onPress={() => setSelectedHour((h) => (h + 23) % 24)}
                style={{
                  minHeight: 44,
                  minWidth: 36,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="body" style={{ fontWeight: '700' }}>
                  -
                </Text>
              </PressableSurface>
              <View
                testID="picker-hour-value"
                style={{
                  minHeight: 44,
                  minWidth: 36,
                  paddingHorizontal: 6,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="body" style={{ fontWeight: '700' }}>
                  {hourStr}
                </Text>
              </View>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={`${t('picker.hour')} +`}
                pressedStyle="overlay"
                testID="picker-hour-plus"
                onPress={() => setSelectedHour((h) => (h + 1) % 24)}
                style={{
                  minHeight: 44,
                  minWidth: 36,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="body" style={{ fontWeight: '700' }}>
                  +
                </Text>
              </PressableSurface>
            </View>

            <Text role="body" style={{ fontWeight: '700', color: colors.mutedForeground }}>
              :
            </Text>

            {/* Minute stepper */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={`${t('picker.minute')} -`}
                pressedStyle="overlay"
                testID="picker-minute-minus"
                onPress={() => setSelectedMinute((m) => (m + 59) % 60)}
                style={{
                  minHeight: 44,
                  minWidth: 36,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="body" style={{ fontWeight: '700' }}>
                  -
                </Text>
              </PressableSurface>
              <View
                testID="picker-minute-value"
                style={{
                  minHeight: 44,
                  minWidth: 36,
                  paddingHorizontal: 6,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.muted,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="body" style={{ fontWeight: '700' }}>
                  {minuteStr}
                </Text>
              </View>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={`${t('picker.minute')} +`}
                pressedStyle="overlay"
                testID="picker-minute-plus"
                onPress={() => setSelectedMinute((m) => (m + 1) % 60)}
                style={{
                  minHeight: 44,
                  minWidth: 36,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.background,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text role="body" style={{ fontWeight: '700' }}>
                  +
                </Text>
              </PressableSurface>
            </View>

            {/* AM / PM toggle */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('picker.am')}
                pressedStyle="overlay"
                testID="picker-am"
                onPress={() => {
                  if (isPM) setSelectedHour((h) => h - 12);
                }}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 10,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: !isPM ? colors.primary : colors.border,
                  backgroundColor: !isPM ? colors.primary : colors.card,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  role="caption"
                  style={{
                    fontWeight: '700',
                    color: !isPM ? colors.primaryForeground : colors.foreground,
                  }}
                >
                  {t('picker.am')}
                </Text>
              </PressableSurface>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('picker.pm')}
                pressedStyle="overlay"
                testID="picker-pm"
                onPress={() => {
                  if (!isPM) setSelectedHour((h) => h + 12);
                }}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 10,
                  borderRadius: tokens.radius.sm,
                  borderWidth: 1,
                  borderColor: isPM ? colors.primary : colors.border,
                  backgroundColor: isPM ? colors.primary : colors.card,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  role="caption"
                  style={{
                    fontWeight: '700',
                    color: isPM ? colors.primaryForeground : colors.foreground,
                  }}
                >
                  {t('picker.pm')}
                </Text>
              </PressableSurface>
            </View>
          </View>
        </View>
      ) : null}

      {/* Action Footer */}
      <View
        style={{
          marginTop: tokens.spacing.md,
          gap: tokens.spacing.sm,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: tokens.spacing.sm,
          }}
        >
          <Button
            label={t('picker.today')}
            variant="secondary"
            size="md"
            onPress={handleToday}
            testID="picker-today"
          />
          <Button
            label={t('picker.clear')}
            variant="ghost"
            size="md"
            onPress={handleClear}
            testID="picker-clear"
          />
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: tokens.spacing.sm,
          }}
        >
          <View style={{ flex: 1 }}>
            <Button
              label={t('picker.cancel')}
              variant="secondary"
              size="md"
              onPress={onClose}
              testID="picker-cancel"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={t('picker.apply')}
              variant="primary"
              size="md"
              onPress={handleApply}
              testID="picker-apply"
            />
          </View>
        </View>
      </View>
    </SheetModal>
  );
}
