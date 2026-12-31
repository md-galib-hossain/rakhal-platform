/**
 * One bottom-tab button (WP6, modernized with brand PNG icons and active pill).
 * Rendered through `TabTrigger asChild`, which hands it `isFocused` and `onPress`.
 * A tab the account may not see renders nothing.
 *
 * At large system font scale (`shouldStack`) the bar is stacked and taller: icon above a label that wraps by whole word at
 * full size; buttons size to their label instead of five equal columns. Shrinking (one line, `adjustsFontSizeToFit`)
 * stays as the normal-scale look and as a last-resort guard when one word is wider than its column.
 *
 * 56dp minimum height, touch targets >= 48dp, label always visible,
 * selected = brand active pill behind the icon + primary label + selected state (the pill is the single indicator).
 * ADR-007 compliant: no drop shadows, 1px borders and token fills only.
 */
import { useEffect, useState, type ReactNode } from 'react';
import type { PressableProps, TextLayoutEvent } from 'react-native';
import { useWindowDimensions, View } from 'react-native';
import {
  CattleIcon,
  EventsIcon,
  FinanceIcon,
  FeedIcon,
  HealthIcon,
  HomeIcon,
  InventoryIcon,
  MilkIcon,
  MoreIcon,
  PurchasingIcon,
  SalesIcon,
  SettingsIcon,
  TasksIcon,
} from '../assets/icons/index.ts';
import { ReportsIcon } from '../reports/ReportIcons.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { ClockIcon } from '../cattle/CattleIcons.tsx';
import { ReproductionIcon } from '../reproduction/ReproductionIcon.tsx';
import { TrophyIcon } from '../scoreboard/BoardIcons.tsx';
import { SubscriptionIcon } from '../subscription/SubscriptionIcon.tsx';
import { SupportIcon } from '../support/SupportIcon.tsx';
import { splitsWord } from './label-wrap.ts';
import type { MoreItemKey, TabConfig, TabKey } from './nav-config.ts';

export interface TabButtonProps {
  /** A bar tab, or a More-menu item (same look and size). */
  tab: Pick<TabConfig, 'labelKey'> & { key: TabKey | MoreItemKey };
  /** Overrides the default `tab-<key>` test id. */
  testID?: string;
  /** Set on the More button: whether the expansion is open. */
  expanded?: boolean;
  visible: boolean;
  /** Injected by `TabTrigger asChild`. Drives the highlight. */
  isFocused?: boolean;
  /** Screen-reader `selected` state; defaults to `isFocused`. More passes the route-based value so only one tab is selected while it is open. */
  selected?: boolean;
  onPress?: PressableProps['onPress'];
}

export function renderTabIcon(key: TabKey | MoreItemKey | string, color: string, isFocused: boolean, size = 22): ReactNode {
  switch (key) {
    case 'home':
      return <HomeIcon size={size} color={color} focused={isFocused} />;
    case 'farmProfile': // the farm art of the brand
    case 'cattle':
      return <CattleIcon size={size} color={color} focused={isFocused} />;
    case 'milk':
      return <MilkIcon size={size} color={color} focused={isFocused} />;
    case 'events':
      return <EventsIcon size={size} color={color} focused={isFocused} />;
    case 'inventory':
      return <InventoryIcon size={size} color={color} focused={isFocused} />;
    case 'tasks':
      return <TasksIcon size={size} color={color} focused={isFocused} />;
    case 'feed':
    case 'formulator':
      return <FeedIcon size={size} color={color} focused={isFocused} />;
    case 'purchasing':
      return <PurchasingIcon size={size} color={color} focused={isFocused} />;
    case 'finance':
      return <FinanceIcon size={size} color={color} focused={isFocused} />;
    case 'reports':
      return <ReportsIcon size={size} color={color} />;
    case 'sales':
      return <SalesIcon size={size} color={color} focused={isFocused} />;
    case 'reproduction':
      return <ReproductionIcon size={size} color={color} focused={isFocused} />;
    case 'scoreboard':
      return <TrophyIcon size={size} color={color} focused={isFocused} />;
    case 'activity':
      return <ClockIcon size={size} color={color} />;
    case 'subscription':
      return <SubscriptionIcon size={size} color={color} focused={isFocused} />;
    case 'support':
      return <SupportIcon size={size} color={color} focused={isFocused} />;
    case 'settings':
      return <SettingsIcon size={size} color={color} focused={isFocused} />;
    case 'health':
    case 'healthPlans':
      return <HealthIcon size={size} color={color} focused={isFocused} />;
    case 'more':
    default:
      return <MoreIcon size={size} color={color} focused={isFocused} />;
  }
}

export function TabButton({ tab, visible, isFocused = false, selected = isFocused, onPress, testID, expanded }: TabButtonProps) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const { fontScale } = useWindowDimensions();
  const stacked = shouldStack(fontScale);
  const label = t(tab.labelKey);
  // Last-resort guard: set when React Native broke a word across lines; cleared when the label or scale changes.
  const [splitWord, setSplitWord] = useState(false);
  useEffect(() => setSplitWord(false), [label, stacked]);
  if (!visible) return null;
  const shrink = !stacked || splitWord;

  const activeColor = colors.primaryText;
  const inactiveColor = colors.mutedForeground;
  const iconColor = isFocused ? activeColor : inactiveColor;

  return (
    <PressableSurface
      accessibilityRole="tab"
      accessibilityLabel={t(tab.labelKey)}
      accessibilityState={expanded === undefined ? { selected } : { selected, expanded }}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID ?? `tab-${tab.key}`}
      style={{
        ...(stacked ? { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' as const } : { flex: 1 }),
        minHeight: tokens.touchTarget.primary,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: stacked ? tokens.spacing.sm : tokens.spacing.xs,
        paddingHorizontal: stacked ? tokens.spacing.xs : 0,
      }}
    >
      <View
        testID={`${testID ?? `tab-${tab.key}`}-pill`}
        style={{
          paddingHorizontal: tokens.spacing.lg,
          paddingVertical: 4,
          borderRadius: tokens.radius.full,
          backgroundColor: isFocused ? colors.successTint : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {renderTabIcon(tab.key, iconColor, isFocused)}
      </View>
      <Text
        role="caption"
        color={isFocused ? 'primaryText' : 'mutedForeground'}
        // Stacked: wraps by whole word at full size. Otherwise (or if a word still splits) one line that shrinks to fit.
        numberOfLines={shrink ? 1 : undefined}
        adjustsFontSizeToFit={shrink}
        minimumFontScale={shrink ? 0.6 : undefined}
        onTextLayout={
          stacked && !splitWord
            ? (event: TextLayoutEvent) => {
                if (splitsWord(label, event.nativeEvent.lines.map((line) => line.text))) setSplitWord(true);
              }
            : undefined
        }
        style={{ textAlign: 'center', marginTop: 4, alignSelf: 'stretch' }}
      >
        {label}
      </Text>
    </PressableSurface>
  );
}
