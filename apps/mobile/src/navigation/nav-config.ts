/**
 * Navigation config (WP6, T-20261206-galib-05): the one place that says which bottom tabs exist, in which order, and which permission a
 * tab needs (Home | Cattle | Milk | Feeding in the bar, then Events, Inventory, Tasks, More; Feeding took Events' bar slot 2026-12-18 because it is used more). Pure: node --test imports it.
 *
 * A tab with `permission: null` is always shown. Permission keys are the API's (`cattle.read`, `milk.read`,
 * `task.read`), matched through `can` so `*` and `resource.*` work. The same config drives the tab bar and the
 * screen-level `PermissionGate`, so a worker without a permission sees no tab AND cannot reach the screen by a deep link.
 */
import type { MessageKey } from '../i18n/messages.ts';
import { can, type Permission } from '../permissions/can.ts';

export type TabKey =
  | 'home'
  | 'cattle'
  | 'milk'
  | 'events'
  | 'inventory'
  | 'purchasing'
  | 'feed'
  | 'tasks'
  | 'formulator'
  | 'more';

export interface TabConfig {
  key: TabKey;
  /** expo-router route name inside `app/(tabs)` (`index` is Home). */
  routeName: string;
  /** Absolute path used for navigation and for restoring the last tab. */
  href:
    | '/'
    | '/cattle'
    | '/milk'
    | '/events'
    | '/inventory'
    | '/purchasing'
    | '/feed'
    | '/tasks'
    | '/formulator'
    | '/more';
  labelKey: MessageKey;
  permission: Permission | null;
}

export const TABS: readonly TabConfig[] = [
  { key: 'home', routeName: 'index', href: '/', labelKey: 'nav.home', permission: null },
  { key: 'cattle', routeName: 'cattle', href: '/cattle', labelKey: 'nav.cattle', permission: 'cattle.read' },
  { key: 'milk', routeName: 'milk', href: '/milk', labelKey: 'nav.milk', permission: 'milk.read' },
  { key: 'feed', routeName: 'feed', href: '/feed', labelKey: 'feed.title', permission: 'feed.read' },
  { key: 'events', routeName: 'events', href: '/events', labelKey: 'nav.events', permission: 'cattle.read' },
  {
    key: 'inventory',
    routeName: 'inventory',
    href: '/inventory',
    labelKey: 'nav.inventory',
    permission: 'inventory.read',
  },
  {
    key: 'purchasing',
    routeName: 'purchasing',
    href: '/purchasing',
    labelKey: 'nav.purchasing',
    permission: 'purchasing.read',
  },
  { key: 'tasks', routeName: 'tasks', href: '/tasks', labelKey: 'nav.tasks', permission: 'task.read' },
  { key: 'formulator', routeName: 'formulator', href: '/formulator', labelKey: 'nav.formulator', permission: 'feed.read' },
  { key: 'more', routeName: 'more', href: '/more', labelKey: 'nav.more', permission: null },
];

/** Tabs the account may see, in config order. `granted` null/undefined means permissions are not known yet. */
export function visibleTabs(granted: readonly Permission[] | null | undefined): TabConfig[] {
  return TABS.filter((tab) => can(granted, tab.permission));
}

export function tabByHref(href: string): TabConfig | undefined {
  return TABS.find((tab) => tab.href === href);
}

/** Tabs drawn in the bottom bar itself. Every other tab, plus the extra screens, lives in the More sheet. */
export const BAR_TAB_KEYS: readonly TabKey[] = ['home', 'cattle', 'milk', 'feed'];

export type MoreItemKey = 'inventory' | 'purchasing' | 'tasks' | 'events' | 'formulator' | 'settings';

export interface MoreItem {
  key: MoreItemKey;
  /** Where the item goes. Inventory, Purchasing, Tasks, Events, Formulator and Settings are hidden tabs (the bottom bar stays). */
  href: '/inventory' | '/purchasing' | '/tasks' | '/events' | '/formulator' | '/more';
  labelKey: MessageKey;
  permission: Permission | null;
}

/** Items in the More sheet, in display order. Same permission keys as the screens behind them. */
export const MORE_ITEMS: readonly MoreItem[] = [
  { key: 'inventory', href: '/inventory', labelKey: 'nav.inventory', permission: 'inventory.read' },
  { key: 'purchasing', href: '/purchasing', labelKey: 'nav.purchasing', permission: 'purchasing.read' },
  { key: 'tasks', href: '/tasks', labelKey: 'nav.tasks', permission: 'task.read' },
  { key: 'events', href: '/events', labelKey: 'nav.events', permission: 'cattle.read' },
  { key: 'formulator', href: '/formulator', labelKey: 'nav.formulator', permission: 'feed.read' },
  { key: 'settings', href: '/more', labelKey: 'nav.settings', permission: null },
];

export function visibleMoreItems(granted: readonly Permission[] | null | undefined): MoreItem[] {
  return MORE_ITEMS.filter((item) => can(granted, item.permission));
}

/** True while the current path is one of the screens reached through More (so the More button shows as active). */
export function isMorePath(pathname: string): boolean {
  return MORE_ITEMS.some((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}

export const DEFAULT_TAB: TabConfig = TABS[0] as TabConfig;

/** Where to land on relaunch: the stored tab when it still exists and is permitted, else Home. */
export function resolveStartTab(stored: string | null | undefined, granted: readonly Permission[] | null | undefined): TabConfig {
  const tab = stored ? tabByHref(stored) : undefined;
  return tab && can(granted, tab.permission) ? tab : DEFAULT_TAB;
}
