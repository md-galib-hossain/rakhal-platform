/**
 * Building blocks of the Settings screen: a bordered group, one row per setting (icon, name, control or value on
 * the right), a compact segmented control and the toggle tile. ADR-007: 1px borders and fills only.
 */
import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { SettingsIcon, type SettingsIconName } from './SettingsIcons.tsx';

const TILE = 36;

export function SettingsGroup({ title, children, testID }: { title?: string; children: ReactNode; testID?: string }) {
  const { colors, tokens } = useTheme();
  return (
    <View testID={testID} style={{ gap: tokens.spacing.xs }}>
      {title ? (
        <Text role="caption" color="mutedForeground" accessibilityRole="header" style={{ fontWeight: '700', paddingHorizontal: tokens.spacing.xs }}>
          {title}
        </Text>
      ) : null}
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.lg, backgroundColor: colors.card, overflow: 'hidden' }}>
        {children}
      </View>
    </View>
  );
}

/** Hairline between rows, starting where the row text starts. */
export function Divider() {
  const { colors, tokens } = useTheme();
  return <View style={{ height: 1, marginLeft: tokens.spacing.md + TILE + tokens.spacing.sm, backgroundColor: colors.border }} />;
}

export function IconTile({ name }: { name: SettingsIconName }) {
  const { colors, tokens } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: TILE, height: TILE, borderRadius: tokens.radius.md, backgroundColor: colors.successTint, alignItems: 'center', justifyContent: 'center' }}
    >
      <SettingsIcon name={name} color={colors.primary} />
    </View>
  );
}

interface RowProps {
  icon?: SettingsIconName;
  title: string;
  subtitle?: ReactNode;
  /** Right side: a control, a badge or a short value. Drops under the name when it does not fit. */
  trailing?: ReactNode;
  /** Makes the whole row one button with a chevron. */
  onPress?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}

export function SettingsRow({ icon, title, subtitle, trailing, onPress, accessibilityLabel, testID }: RowProps) {
  const { colors, tokens } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  const style = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
    minHeight: subtitle ? 64 : 56,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
  } as const;
  const content = (
    <>
      {icon ? <IconTile name={icon} /> : null}
      <View
        style={{
          flex: 1,
          flexDirection: stacked ? 'column' : 'row',
          flexWrap: stacked ? 'nowrap' : 'wrap',
          alignItems: stacked ? 'stretch' : 'center',
          justifyContent: 'space-between',
          gap: tokens.spacing.xs,
        }}
      >
        <View style={{ flexShrink: 1 }}>
          <Text role="label">{title}</Text>
          {subtitle}
        </View>
        {trailing ? <View style={{ alignItems: stacked && onPress ? 'flex-start' : undefined }}>{trailing}</View> : null}
      </View>
      {onPress ? <Glyph name="chevronRight" size={20} color="mutedForeground" /> : null}
    </>
  );
  return onPress ? (
    <PressableSurface testID={testID} accessibilityRole="button" accessibilityLabel={accessibilityLabel} pressedStyle="overlay" focusInset onPress={onPress} style={{ ...style, backgroundColor: colors.card }}>
      {content}
    </PressableSurface>
  ) : (
    <View testID={testID} style={style}>
      {content}
    </View>
  );
}

/** A row that is only an action (sync, sign out): no chevron, the colour and the words say what it does. */
export function ActionRow({ title, tone, onPress, testID }: { title: string; tone: 'primary' | 'destructive'; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      pressedStyle="overlay"
      focusInset
      onPress={onPress}
      style={{ minHeight: tokens.touchTarget.min, alignItems: 'center', justifyContent: 'center', paddingHorizontal: tokens.spacing.md, paddingVertical: tokens.spacing.sm, backgroundColor: colors.card }}
    >
      <Text role="label" color={tone === 'primary' ? 'primary' : 'destructiveText'}>
        {title}
      </Text>
    </PressableSurface>
  );
}

export interface Segment<T extends string> {
  value: T;
  label: string;
  /** Spoken name when it differs from the visible label. */
  accessibilityLabel?: string;
  testID: string;
}

/** One track, one filled segment with a check (colour is not the only signal). Only as wide as its words. */
export function Segmented<T extends string>({ segments, value, onChange }: { segments: readonly Segment<T>[]; value: T; onChange: (next: T) => void }) {
  const { colors, tokens } = useTheme();
  const { fontScale } = useWindowDimensions();
  const column = fontScale >= 1.8;
  const fill = shouldStack(fontScale);
  return (
    <View style={{ flexDirection: column ? 'column' : 'row', padding: 2, gap: 2, borderRadius: tokens.radius.lg, backgroundColor: colors.muted }}>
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
              flexGrow: fill && !column ? 1 : 0,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              minHeight: tokens.touchTarget.min,
              minWidth: tokens.touchTarget.min,
              paddingHorizontal: tokens.spacing.sm,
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

/** One of several on/off choices laid side by side; two per line at large text. */
export function ToggleTile({ label, checked, icon, onPress, testID }: { label: string; checked: boolean; icon: ReactNode; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <PressableSurface
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      pressedStyle="overlay"
      onPress={onPress}
      style={{
        flexGrow: 1,
        flexBasis: stacked ? '40%' : 0,
        minHeight: 64,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        padding: tokens.spacing.xs,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: checked ? colors.primaryEdge : colors.border,
        backgroundColor: checked ? colors.successTint : colors.card,
      }}
    >
      {checked ? (
        <View style={{ position: 'absolute', top: 4, right: 4 }}>
          <Glyph name="check" size={16} color="primary" />
        </View>
      ) : null}
      {icon}
      <Text role="caption" color={checked ? 'foreground' : 'mutedForeground'} style={{ textAlign: 'center' }}>
        {label}
      </Text>
    </PressableSurface>
  );
}
