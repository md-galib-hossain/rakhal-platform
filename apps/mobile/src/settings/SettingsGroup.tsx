/**
 * Building blocks of the Settings screen: a captioned bordered group, the soft icon tile of a row and a
 * segmented control. ADR-007: 1px borders and fills only.
 */
import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { SettingsIcon, type SettingsIconName } from './SettingsIcons.tsx';

export function SettingsGroup({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View testID={testID} style={{ gap: tokens.spacing.xs }}>
      <Text role="caption" color="mutedForeground" accessibilityRole="header" style={{ fontWeight: '700', paddingHorizontal: tokens.spacing.xs }}>
        {title}
      </Text>
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.lg, backgroundColor: colors.card, overflow: 'hidden' }}>
        {children}
      </View>
    </View>
  );
}

export function Divider() {
  const { colors, tokens } = useTheme();
  return <View style={{ height: 1, marginHorizontal: tokens.spacing.md, backgroundColor: colors.border }} />;
}

export function IconTile({ name }: { name: SettingsIconName }) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: 36, height: 36, borderRadius: tokens.radius.md, backgroundColor: colors.successTint, alignItems: 'center', justifyContent: 'center' }}
    >
      <SettingsIcon name={name} color={colors.primary} />
    </View>
  );
}

/** Icon tile and name of a row whose control sits under it. */
export function RowTitle({ icon, title }: { icon: SettingsIconName; title: string }) {
  const { tokens } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
      <IconTile name={icon} />
      <Text role="label" style={{ flexShrink: 1 }}>
        {title}
      </Text>
    </View>
  );
}

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Spoken name when the visible label is short (language). */
  accessibilityLabel?: string;
  testID: string;
}

/** One bordered track, one filled segment with a check (colour is not the only signal). */
export function Segmented<T extends string>({ segments, value, onChange }: { segments: readonly Segment<T>[]; value: T; onChange: (next: T) => void }) {
  const { colors, tokens } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <View
      style={{
        flexDirection: stacked ? 'column' : 'row',
        gap: tokens.spacing.xs,
        padding: tokens.spacing.xs,
        borderRadius: tokens.radius.lg,
        backgroundColor: colors.muted,
      }}
    >
      {segments.map((segment) => {
        const selected = segment.value === value;
        return (
          <PressableSurface
            key={segment.value}
            testID={segment.testID}
            accessibilityRole="button"
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            accessibilityState={{ selected }}
            pressedStyle="overlay"
            onPress={() => onChange(segment.value)}
            style={{
              flex: stacked ? undefined : 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: tokens.spacing.xs,
              minHeight: tokens.touchTarget.min,
              paddingHorizontal: tokens.spacing.xs,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: selected ? colors.primaryEdge : colors.muted,
              backgroundColor: selected ? colors.card : colors.muted,
            }}
          >
            {selected ? <Glyph name="check" size={16} color="primary" /> : null}
            <Text role="label" color={selected ? 'foreground' : 'mutedForeground'}>
              {segment.label}
            </Text>
          </PressableSurface>
        );
      })}
    </View>
  );
}
