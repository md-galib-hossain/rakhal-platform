/**
 * Jump to any finished month. Fixed title, scrolling list, pinned Close (owner rule for every sheet). Picking a month
 * applies at once.
 */
import { View } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import type { ReportMonth } from './reports-model.ts';

const STATE_KEY: Record<'COMPLETED' | 'QUEUED' | 'PROCESSING' | 'FAILED' | 'NONE', MessageKey> = {
  COMPLETED: 'report.month.ready',
  QUEUED: 'report.month.pending',
  PROCESSING: 'report.month.pending',
  FAILED: 'report.month.failed',
  NONE: 'report.month.none',
};

export function MonthSheet({
  visible,
  months,
  selected,
  label,
  onSelect,
  onClose,
}: {
  visible: boolean;
  months: readonly ReportMonth[];
  selected: string;
  label: (month: string) => string;
  onSelect: (month: string) => void;
  onClose: () => void;
}) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('report.month.title')}
      onClose={onClose}
      testID="report-month-sheet"
      noCancel
      actions={[{ label: t('common.close'), onPress: onClose, variant: 'secondary', testID: 'report-month-close' }]}
    >
      <View accessibilityRole="radiogroup">
        {months.map((item, i) => {
          const active = item.month === selected;
          const state = t(STATE_KEY[item.report?.status ?? 'NONE']);
          return (
            <PressableSurface
              key={item.month}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={`${label(item.month)}, ${state}`}
              pressedStyle="overlay"
              onPress={() => {
                onSelect(item.month);
                onClose();
              }}
              testID={`report-month-${item.month}`}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.sm,
                minHeight: tokens.touchTarget.min,
                paddingVertical: tokens.spacing.xs,
                paddingHorizontal: tokens.spacing.sm,
                borderTopWidth: i > 0 ? 1 : 0,
                borderTopColor: colors.border,
                backgroundColor: active ? colors.successTint : 'transparent',
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text role="label" color="foreground" weight={active ? 'semibold' : 'regular'}>
                  {label(item.month)}
                </Text>
                <Text role="caption" color={active ? 'foreground' : 'mutedForeground'}>
                  {state}
                </Text>
              </View>
              {active ? <Glyph name="check" size={20} color="primary" /> : null}
            </PressableSurface>
          );
        })}
      </View>
    </PurchasingSheetFrame>
  );
}
