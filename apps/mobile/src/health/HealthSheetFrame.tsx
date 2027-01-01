/**
 * The sheet shell for Healthcare: a copy of `PurchasingSheetFrame`, to be folded back into it (T4-S3). `SheetModal`
 * handles the Android keyboard, so there is no spacer here.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { FOCUS_RING_OFFSET, FOCUS_RING_WIDTH } from '../components/internal/focus-ring.ts';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import type { FooterAction } from '../purchasing/PurchasingSheetFrame.tsx';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

const RING_ROOM = FOCUS_RING_OFFSET + FOCUS_RING_WIDTH;

export interface HealthSheetFrameProps {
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
  /** A pinned footer with its own layout, instead of `actions`. */
  footer?: ReactNode;
  /** Buttons in the pinned footer, left to right, after Cancel. Omit for a sheet with no action (the close icon is always in the header). */
  actions?: readonly FooterAction[];
  /** Skip the Cancel button the footer adds in front of `actions`. */
  noCancel?: boolean;
  testID: string;
  maxHeightFraction?: number;
}

export function HealthSheetFrame({
  visible,
  title,
  subtitle,
  onClose,
  busy = false,
  error,
  notice,
  children,
  footer,
  actions = [],
  noCancel = false,
  testID,
  maxHeightFraction = 0.92,
}: HealthSheetFrameProps) {
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const showFooter = actions.length > 0;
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
        <KeyboardScrollView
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
        </KeyboardScrollView>

        {footer ? (
          <View testID={`${testID}-footer`} style={{ paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
            {footer}
          </View>
        ) : null}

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
      </View>
    </SheetModal>
  );
}
