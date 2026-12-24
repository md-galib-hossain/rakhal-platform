/**
 * Shared sheet shell for every Purchasing sheet (LESSONS 2026-12-16 pinned footer): a FIXED header (title, close, error
 * line), a scrolling body, and a FIXED footer that never scrolls. `SheetModal scrollable={false}` so the footer stays put
 * above the keyboard and at 200% font. ADR-007: 1px border, no shadow.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, ScrollView, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { FOCUS_RING_OFFSET, FOCUS_RING_WIDTH } from '../components/internal/focus-ring.ts';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';

const RING_ROOM = FOCUS_RING_OFFSET + FOCUS_RING_WIDTH;

export interface FooterAction {
  label: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'destructive';
  testID: string;
}

export interface PurchasingSheetFrameProps {
  visible: boolean;
  title: string;
  /** Second line under the title (e.g. the purchase number). */
  subtitle?: string;
  onClose: () => void;
  busy?: boolean;
  error?: string | null;
  /** Shown in the fixed header, warning tone (offline: writes are online only). */
  notice?: string | null;
  children: ReactNode;
  /** Buttons in the pinned footer, left to right, after Cancel. Omit for a sheet with no action (the close icon is always in the header). */
  actions?: readonly FooterAction[];
  /** Skip the Cancel button the footer adds in front of `actions`. */
  noCancel?: boolean;
  testID: string;
  maxHeightFraction?: number;
}

export function PurchasingSheetFrame({
  visible,
  title,
  subtitle,
  onClose,
  busy = false,
  error,
  notice,
  children,
  actions = [],
  noCancel = false,
  testID,
  maxHeightFraction = 0.92,
}: PurchasingSheetFrameProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const showFooter = actions.length > 0;
  // The sheet does not move for the Android keyboard (LESSONS 2026-12-24): a spacer of its height keeps the footer above.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
      setKeyboard(0);
    };
  }, [visible]);
  return (
    <SheetModal
      visible={visible}
      onRequestClose={onClose}
      dismissable={!busy}
      scrollable={false}
      maxHeightFraction={maxHeightFraction}
      testID={testID}
    >
      <View style={{ flexShrink: 1, gap: tokens.spacing.md }}>
        <View style={{ gap: tokens.spacing.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SheetTitle>{title}</SheetTitle>
              {subtitle ? (
                <Text role="caption" color="mutedForeground" testID={`${testID}-subtitle`}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <IconButton
              icon="close"
              accessibilityLabel={t('picker.close')}
              variant="ghost"
              size="md"
              disabled={busy}
              onPress={onClose}
              testID={`${testID}-close`}
            />
          </View>
          {error ? (
            <Text role="label" color="destructiveText" testID={`${testID}-error`} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          {notice ? (
            <Text role="label" color="warningText" testID={`${testID}-notice`}>
              {notice}
            </Text>
          ) : null}
        </View>

        {/* The focus ring sits 4dp outside a control (2dp gap + 2dp ring) and a ScrollView clips at its edges: the
            scroller bleeds RING_ROOM past the sheet padding and the content is padded back in. */}
        <ScrollView
          style={{ flexShrink: 1, marginHorizontal: -RING_ROOM }}
          contentContainerStyle={{
            gap: tokens.spacing.md,
            paddingTop: RING_ROOM,
            paddingHorizontal: RING_ROOM,
            paddingBottom: tokens.spacing.sm,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          testID={`${testID}-body`}
        >
          {children}
        </ScrollView>

        {showFooter ? (
          <View
            testID={`${testID}-footer`}
            style={{
              flexDirection: 'row',
              gap: tokens.spacing.sm,
              paddingTop: tokens.spacing.sm,
              borderTopWidth: 1,
              borderTopColor: colors.border,
            }}
          >
            {noCancel ? null : (
              <View style={{ flex: 1, flexDirection: 'row' }}>
                <Button
                  label={t('common.cancel')}
                  variant="secondary"
                  size="lg"
                  grow
                  disabled={busy}
                  onPress={onClose}
                  testID={`${testID}-cancel`}
                />
              </View>
            )}
            {actions.map((a) => (
              <View key={a.testID} style={{ flex: 1, flexDirection: 'row' }}>
                <Button
                  label={a.label}
                  variant={a.variant ?? 'primary'}
                  size="lg"
                  grow
                  loading={a.loading}
                  disabled={a.disabled}
                  onPress={a.onPress}
                  testID={a.testID}
                />
              </View>
            ))}
          </View>
        ) : null}
        {keyboard > 0 ? <View style={{ height: keyboard }} testID={`${testID}-keyboard`} /> : null}
      </View>
    </SheetModal>
  );
}

/** Label of a field group: required ones carry a red "*", the others say "(optional)". Same look as the task sheet. */
export function FieldHeader({ label, required = false }: { label: string; required?: boolean }) {
  const { t } = useLocale();
  return (
    <Text role="label" color="foreground">
      {label}
      {required ? (
        <Text role="label" color="destructiveText">
          {' *'}
        </Text>
      ) : (
        <Text role="label" color="mutedForeground">{` (${t('field.optional')})`}</Text>
      )}
    </Text>
  );
}

/** A label / value line inside a detail sheet. */
export function InfoLine({
  label,
  value,
  strong = false,
  tone = 'foreground',
  testID,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: 'foreground' | 'destructiveText' | 'primaryText';
  testID?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: tokens.spacing.md }} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text role="label" color="mutedForeground" style={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Text role="label" color={tone} style={{ fontWeight: strong ? '800' : '600', flexShrink: 1, textAlign: 'right' }} testID={testID}>
        {value}
      </Text>
    </View>
  );
}
