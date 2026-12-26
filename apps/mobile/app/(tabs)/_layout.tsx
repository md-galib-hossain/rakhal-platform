import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'expo-router';
import { View } from 'react-native';
import { TabList, TabSlot, TabTrigger, Tabs } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth/AuthProvider.tsx';
import { KeyboardRoom } from '../../src/components/internal/KeyboardRoom.tsx';
import { AppHeader } from '../../src/navigation/AppHeader.tsx';
import { BAR_TAB_KEYS, TABS, isMorePath, visibleTabs } from '../../src/navigation/nav-config.ts';
import { MoreExpansion } from '../../src/navigation/MoreExpansion.tsx';
import { TabButton } from '../../src/navigation/TabButton.tsx';
import { useLastTab } from '../../src/navigation/useLastTab.ts';
import { useLocale } from '../../src/providers/LocaleProvider.tsx';
import { useTheme } from '../../src/providers/ThemeProvider.tsx';

const moreTab = TABS.find((tab) => tab.key === 'more') as (typeof TABS)[number];

/**
 * Shell (WP6): header + routed screen + bottom tab bar. The bar shows Home, Animal, Milk, Events and More; More opens an
 * animated expansion of the bar itself (the bar stays visible) with the rest (Inventory, Tasks, Feed, Settings). All routes are always registered (so a deep
 * link resolves to the screen's PermissionGate instead of "not found"); only tabs the account may see are drawn.
 */
export default function TabsLayout() {
  const { permissions } = useAuth();
  const { t } = useLocale();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  useLastTab();
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);
  const [barHeight, setBarHeight] = useState(0);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  // Any navigation (a bar tab, or a More item) collapses the expansion.
  useEffect(() => setMoreOpen(false), [pathname]);

  const visible = new Set(visibleTabs(permissions).map((tab) => tab.key));

  return (
    <Tabs style={{ flex: 1, backgroundColor: colors.card }} options={{ backBehavior: 'initialRoute' }}>
      {/* While More is open the scrim covers the header and screen; hide them from screen readers too. */}
      <View
        style={{ flex: 1 }}
        importantForAccessibility={moreOpen ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={moreOpen}
        testID="tabs-content"
      >
        <AppHeader />
        <KeyboardRoom>
          <TabSlot style={{ flex: 1 }} />
        </KeyboardRoom>
      </View>
      <TabList
        accessibilityRole="tablist"
        accessibilityLabel={t('nav.tabsLabel')}
        onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
        style={{
          flexDirection: 'row',
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingBottom: insets.bottom,
        }}
      >
        {/* Every route keeps a trigger so deep links resolve; only the bar tabs draw a button. */}
        {TABS.map((tab) => (
          <TabTrigger key={tab.key} name={tab.routeName} href={tab.href} asChild>
            <TabButton tab={tab} visible={BAR_TAB_KEYS.includes(tab.key) && visible.has(tab.key)} />
          </TabTrigger>
        ))}
        <TabButton
          tab={moreTab}
          visible
          isFocused={moreOpen || isMorePath(pathname)}
          selected={isMorePath(pathname)}
          expanded={moreOpen}
          onPress={() => setMoreOpen((open) => !open)}
        />
      </TabList>
      <MoreExpansion open={moreOpen} barHeight={barHeight} pathname={pathname} onClose={closeMore} />
    </Tabs>
  );
}
