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
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import {
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { applyDigits, farmDayKey } from '@rakhal/domain';
import { Button } from '../actions/Button.tsx';
import { IconButton } from '../actions/IconButton.tsx';
import { PressableSurface } from '../internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../internal/SheetModal.tsx';
import { useReduceMotion } from '../internal/useReduceMotion.ts';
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
  /** Words for the filled dot (`missing`) and the hollow ring (`partial`): screen-reader text per day and a legend. */
  statusLabels?: { missing?: string; partial?: string };
  /** `YYYY-MM` of the month the calendar shows, on open and on every change. */
  onMonthChange?: (month: string) => void;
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
const WHEEL_ITEM_HEIGHT = 40;
const WHEEL_HOURS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const WHEEL_MINUTES: readonly number[] = Array.from({ length: 60 }, (_, i) => i);

interface WheelColumnProps {
  items: readonly number[];
  selectedValue: number;
  formatValue: (val: number) => string;
  onSelect: (val: number) => void;
  scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  reduceMotion: boolean;
  testID: string;
  itemTestIDPrefix: string;
  accessibilityLabel: string;
}

function WheelColumn({
  items,
  selectedValue,
  formatValue,
  onSelect,
  scrollRef,
  reduceMotion,
  testID,
  itemTestIDPrefix,
  accessibilityLabel,
}: WheelColumnProps) {
  const { colors, tokens } = useTheme();
  const selectedIndex = Math.max(0, items.indexOf(selectedValue));

  const commitOffset = (y: number) => {
    const idx = Math.max(0, Math.min(items.length - 1, Math.round(y / WHEEL_ITEM_HEIGHT)));
    const nextVal = items[idx];
    if (nextVal !== undefined && nextVal !== selectedValue) {
      onSelect(nextVal);
    }
  };

  const handleScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const vy = Math.abs(e.nativeEvent.velocity?.y ?? 0);
    if (vy < 0.1) {
      commitOffset(e.nativeEvent.contentOffset.y);
    }
  };

  const handleMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    commitOffset(e.nativeEvent.contentOffset.y);
  };

  return (
    <View
      style={{
        height: WHEEL_ITEM_HEIGHT * 3,
        width: 68,
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Centered selection highlight band (ADR-007: border + tint, no shadow) */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: WHEEL_ITEM_HEIGHT,
          left: 0,
          right: 0,
          height: WHEEL_ITEM_HEIGHT,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderColor: colors.primary,
          backgroundColor: colors.muted,
          borderRadius: tokens.radius.sm,
        }}
      />
      <ScrollView
        ref={scrollRef}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={WHEEL_ITEM_HEIGHT}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: WHEEL_ITEM_HEIGHT }}
        onLayout={() => {
          scrollRef.current?.scrollTo({
            y: selectedIndex * WHEEL_ITEM_HEIGHT,
            animated: false,
          });
        }}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={handleMomentumScrollEnd}
      >
        {items.map((item, idx) => {
          const isSelected = item === selectedValue;
          const label = formatValue(item);
          return (
            <PressableSurface
              key={item}
              testID={`${itemTestIDPrefix}-${item}`}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: isSelected }}
              pressedStyle="overlay"
              onPress={() => {
                onSelect(item);
                scrollRef.current?.scrollTo({
                  y: idx * WHEEL_ITEM_HEIGHT,
                  animated: !reduceMotion,
                });
              }}
              style={{
                height: WHEEL_ITEM_HEIGHT,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                role="body"
                style={{
                  fontWeight: isSelected ? '700' : '500',
                  color: isSelected ? colors.foreground : colors.mutedForeground,
                }}
              >
                {label}
              </Text>
            </PressableSurface>
          );
        })}
      </ScrollView>
    </View>
  );
}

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
  statusLabels,
  onMonthChange,
  showTime = false,
  hour: initialHour,
  minute: initialMinute,
  onConfirmDateTime,
  testID,
}: DatePickerSheetProps) {
  const { t, digits } = useLocale();
  const { colors, tokens } = useTheme();
  const format = useFormat();
  const reduceMotion = useReduceMotion();

  const hourScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const minuteScrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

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
      const nextHour =
        typeof initialHour === 'number' ? ((initialHour % 24) + 24) % 24 : now.getHours();
      const nextMinute =
        typeof initialMinute === 'number' ? ((initialMinute % 60) + 60) % 60 : now.getMinutes();
      setSelectedHour(nextHour);
      setSelectedMinute(nextMinute);

      if (showTime && mode === 'single') {
        const nextHour12 = nextHour % 12 === 0 ? 12 : nextHour % 12;
        const raf = requestAnimationFrame(() => {
          hourScrollRef.current?.scrollTo({
            y: (nextHour12 - 1) * WHEEL_ITEM_HEIGHT,
            animated: false,
          });
          minuteScrollRef.current?.scrollTo({
            y: nextMinute * WHEEL_ITEM_HEIGHT,
            animated: false,
          });
        });
        return () => cancelAnimationFrame(raf);
      }
    }
    return undefined;
  }, [
    visible,
    initialValue,
    initialRange.startDate,
    initialRange.endDate,
    initialHour,
    initialMinute,
    showTime,
    mode,
  ]);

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
    const now = new Date();
    const today = farmDayKey(now.getTime());
    if (mode === 'single') {
      setSelectedSingle(today);
      if (showTime) {
        const nextHour = now.getHours();
        const nextMinute = now.getMinutes();
        setSelectedHour(nextHour);
        setSelectedMinute(nextMinute);
        const nextHour12 = nextHour % 12 === 0 ? 12 : nextHour % 12;
        hourScrollRef.current?.scrollTo({
          y: (nextHour12 - 1) * WHEEL_ITEM_HEIGHT,
          animated: !reduceMotion,
        });
        minuteScrollRef.current?.scrollTo({
          y: nextMinute * WHEEL_ITEM_HEIGHT,
          animated: !reduceMotion,
        });
      }
    } else {
      setSelectedRange({ startDate: today, endDate: today });
    }
  };

  const sheetTitle =
    title ??
    (mode === 'single'
      ? showTime
        ? t('picker.dateTime')
        : t('picker.singleDate')
      : t('picker.dateRange'));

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
    <SheetModal
      visible={visible}
      onRequestClose={onClose}
      testID={testID ?? 'date-picker-sheet'}
      scrollable={false}
    >
      {/* Header with Title & Close (✕) Button */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: tokens.spacing.xs,
        }}
      >
        {/* A long title wraps; without the shrinking box it pushes the close button off the sheet at 200% font. */}
        <View style={{ flex: 1 }}>
          <SheetTitle>{sheetTitle}</SheetTitle>
        </View>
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

      {/* Only the calendar and time scroll: the header above and the actions below stay on screen. */}
      <ScrollView testID="picker-body" nestedScrollEnabled bounces={false} style={{ flexShrink: 1 }}>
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
          statusLabels={statusLabels}
          onMonthChange={onMonthChange}
          testID="sheet-calendar-grid"
        />

        {/* Scrollable Wheel Time Selector (single mode + showTime) */}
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
                justifyContent: 'center',
                gap: tokens.spacing.sm,
              }}
            >
              {/* Hour Wheel (01..12) */}
              <WheelColumn
                items={WHEEL_HOURS}
                selectedValue={hour12}
                formatValue={(h) => applyDigits(String(h).padStart(2, '0'), digits)}
                onSelect={(nextH12) => {
                  const next24 = isPM
                    ? nextH12 === 12
                      ? 12
                      : nextH12 + 12
                    : nextH12 === 12
                      ? 0
                      : nextH12;
                  setSelectedHour(next24);
                }}
                scrollRef={hourScrollRef}
                reduceMotion={reduceMotion}
                testID="picker-hour-wheel"
                itemTestIDPrefix="picker-hour-item"
                accessibilityLabel={t('picker.hour')}
              />

              <Text role="body" style={{ fontWeight: '700', color: colors.mutedForeground }}>
                :
              </Text>

              {/* Minute Wheel (00..59) */}
              <WheelColumn
                items={WHEEL_MINUTES}
                selectedValue={selectedMinute}
                formatValue={(m) => applyDigits(String(m).padStart(2, '0'), digits)}
                onSelect={setSelectedMinute}
                scrollRef={minuteScrollRef}
                reduceMotion={reduceMotion}
                testID="picker-minute-wheel"
                itemTestIDPrefix="picker-minute-item"
                accessibilityLabel={t('picker.minute')}
              />

              {/* AM / PM toggle pills */}
              <View style={{ flexDirection: 'column', gap: 6, marginLeft: tokens.spacing.xs }}>
                <PressableSurface
                  accessibilityRole="button"
                  accessibilityLabel={t('picker.am')}
                  accessibilityState={{ selected: !isPM }}
                  pressedStyle="overlay"
                  testID="picker-am"
                  onPress={() => {
                    if (isPM) setSelectedHour((h) => h - 12);
                  }}
                  style={{
                    minHeight: 44,
                    minWidth: 54,
                    paddingHorizontal: 12,
                    borderRadius: tokens.radius.sm,
                    borderWidth: 1,
                    borderColor: !isPM ? colors.primary : colors.border,
                    backgroundColor: !isPM ? colors.primary : colors.background,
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
                  accessibilityState={{ selected: isPM }}
                  pressedStyle="overlay"
                  testID="picker-pm"
                  onPress={() => {
                    if (!isPM) setSelectedHour((h) => h + 12);
                  }}
                  style={{
                    minHeight: 44,
                    minWidth: 54,
                    paddingHorizontal: 12,
                    borderRadius: tokens.radius.sm,
                    borderWidth: 1,
                    borderColor: isPM ? colors.primary : colors.border,
                    backgroundColor: isPM ? colors.primary : colors.background,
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
      </ScrollView>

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
