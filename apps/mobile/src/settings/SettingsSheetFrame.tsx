/** Tall settings sheet: fixed title, scrolling body, footer pinned under it (LESSONS 2026-12-16 / 2026-12-18). */
import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';

export type LoadState = 'loading' | 'error' | 'ready';

export interface SettingsSheetFrameProps {
  testID: string;
  title: string;
  onClose: () => void;
  busy: boolean;
  load: LoadState;
  onRetry: () => void;
  children: ReactNode;
  footer: ReactNode;
}

export function SettingsSheetFrame({ testID, title, onClose, busy, load, onRetry, children, footer }: SettingsSheetFrameProps) {
  const { tokens } = useTheme();
  const { t } = useLocale();

  return (
    <SheetModal visible onRequestClose={onClose} dismissable={!busy} scrollable={false} heightFraction={0.92} testID={testID}>
      <View style={{ flex: 1, gap: tokens.spacing.md }}>
        <SheetTitle>{title}</SheetTitle>
        {/* 4dp bleed so the focus ring of edge controls is not clipped (LESSONS 2026-12-22). */}
        <KeyboardScrollView
          style={{ flex: 1, marginHorizontal: -4 }}
          contentContainerStyle={{ padding: 4, gap: tokens.spacing.md }}
        >
          {load === 'loading' ? (
            <View testID={`${testID}-loading`}>
              <SkeletonList rows={5} />
            </View>
          ) : null}
          {load === 'error' ? (
            <>
              <Text color="destructiveText">{t('settings.loadFailed')}</Text>
              <Button label={t('common.retry')} variant="secondary" onPress={onRetry} testID={`${testID}-retry`} />
            </>
          ) : null}
          {load === 'ready' ? children : null}
        </KeyboardScrollView>
        {footer}
      </View>
    </SheetModal>
  );
}

/** Two footer buttons side by side, equal height; one above the other at large text. */
export function ButtonPair({ children }: { children: [ReactNode, ReactNode] }) {
  const { tokens } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <View style={{ flexDirection: stacked ? 'column-reverse' : 'row', gap: tokens.spacing.sm }}>
      {children.map((child, i) => (
        <View key={i} style={stacked ? undefined : { flex: 1, flexDirection: 'row' }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** Save outcome, shown inside the sheet (a toast would sit behind the Modal). */
export function Feedback({ ok, message }: { ok: boolean; message: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View
      testID="settings-feedback"
      accessibilityLiveRegion="polite"
      style={{
        padding: tokens.spacing.sm,
        borderRadius: tokens.radius.md,
        backgroundColor: ok ? colors.successTint : colors.destructiveTint,
      }}
    >
      <Text role="caption" color={ok ? 'foreground' : 'destructiveText'}>
        {message}
      </Text>
    </View>
  );
}
