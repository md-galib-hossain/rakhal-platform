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
  | 'health'
  | 'healthPlans'
  | 'inventory'
  | 'purchasing'
  | 'sales'
  | 'finance'
  | 'reports'
  | 'feed'
  | 'tasks'
  | 'formulator'
  | 'reproduction'
  | 'scoreboard'
  | 'activity'
  | 'subscription'
  | 'farmProfile'
  | 'support'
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
    | '/health'
    | '/health-plans'
    | '/inventory'
    | '/purchasing'
    | '/sales'
    | '/finance'
    | '/reports'
    | '/feed'
    | '/tasks'
    | '/formulator'
    | '/reproduction'
    | '/scoreboard'
    | '/activity'
    | '/subscription'
    | '/farm-profile'
    | '/support'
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
  { key: 'health', routeName: 'health', href: '/health', labelKey: 'nav.health', permission: 'healthcare.read' },
  // No menu item: the route only redirects to Healthcare > Plans. It keeps its trigger so old links resolve.
  { key: 'healthPlans', routeName: 'health-plans', href: '/health-plans', labelKey: 'nav.healthPlans', permission: 'healthcare.read' },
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
  { key: 'sales', routeName: 'sales', href: '/sales', labelKey: 'nav.sales', permission: 'sales.read' },
  { key: 'finance', routeName: 'finance', href: '/finance', labelKey: 'nav.finance', permission: 'finance.read' },
  { key: 'reports', routeName: 'reports', href: '/reports', labelKey: 'nav.reports', permission: 'reports.read' },
  { key: 'tasks', routeName: 'tasks', href: '/tasks', labelKey: 'nav.tasks', permission: 'task.read' },
  { key: 'formulator', routeName: 'formulator', href: '/formulator', labelKey: 'nav.formulator', permission: 'feed.read' },
  {
    key: 'reproduction',
    routeName: 'reproduction',
    href: '/reproduction',
    labelKey: 'nav.reproduction',
    permission: 'reproduction.read',
  },
  {
    key: 'scoreboard',
    routeName: 'scoreboard',
    href: '/scoreboard',
    labelKey: 'nav.scoreboard',
    permission: 'scoreboard.read',
  },
  { key: 'activity', routeName: 'activity', href: '/activity', labelKey: 'activity.title', permission: 'activity.read' },
  {
    key: 'subscription',
    routeName: 'subscription',
    href: '/subscription',
    labelKey: 'nav.subscription',
    permission: 'subscription.read',
  },
  { key: 'farmProfile', routeName: 'farm-profile', href: '/farm-profile', labelKey: 'nav.farmProfile', permission: 'settings.read' },
  { key: 'support', routeName: 'support', href: '/support', labelKey: 'nav.support', permission: null },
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

export type MoreItemKey = 'inventory' | 'purchasing' | 'sales' | 'finance' | 'reports' | 'tasks' | 'events' | 'health' | 'formulator' | 'reproduction' | 'scoreboard' | 'activity' | 'subscription' | 'farmProfile' | 'support' | 'settings';

/** An area of the More sheet: related items shown together under one header. */
export type MoreGroupKey = 'farm' | 'business' | 'app';

export interface MoreItem {
  key: MoreItemKey;
  group: MoreGroupKey;
  /** Where the item goes. Inventory, Purchasing, Tasks, Events, Formulator and Settings are hidden tabs (the bottom bar stays). */
  href: '/inventory' | '/purchasing' | '/sales' | '/finance' | '/reports' | '/tasks' | '/events' | '/health' | '/formulator' | '/reproduction' | '/scoreboard' | '/activity' | '/subscription' | '/farm-profile' | '/support' | '/more';
  labelKey: MessageKey;
  permission: Permission | null;
}

export interface MoreGroup {
  key: MoreGroupKey;
  labelKey: MessageKey;
}

/** Areas in display order. Business holds the money side (Purchasing, Sales, Finance, Inventory). */
export const MORE_GROUPS: readonly MoreGroup[] = [
  { key: 'farm', labelKey: 'nav.group.farm' },
  { key: 'business', labelKey: 'nav.group.business' },
  { key: 'app', labelKey: 'nav.group.app' },
];

/** Items in the More sheet, in display order (grouped by area). Same permission keys as the screens behind them. */
export const MORE_ITEMS: readonly MoreItem[] = [
  { key: 'farmProfile', group: 'farm', href: '/farm-profile', labelKey: 'nav.farmProfile', permission: 'settings.read' },
  { key: 'events', group: 'farm', href: '/events', labelKey: 'nav.events', permission: 'cattle.read' },
  { key: 'reproduction', group: 'farm', href: '/reproduction', labelKey: 'nav.reproduction', permission: 'reproduction.read' },
  { key: 'health', group: 'farm', href: '/health', labelKey: 'nav.health', permission: 'healthcare.read' },
  { key: 'tasks', group: 'farm', href: '/tasks', labelKey: 'nav.tasks', permission: 'task.read' },
  { key: 'formulator', group: 'farm', href: '/formulator', labelKey: 'nav.formulator', permission: 'feed.read' },
  { key: 'scoreboard', group: 'farm', href: '/scoreboard', labelKey: 'nav.scoreboard', permission: 'scoreboard.read' },
  { key: 'purchasing', group: 'business', href: '/purchasing', labelKey: 'nav.purchasing', permission: 'purchasing.read' },
  { key: 'sales', group: 'business', href: '/sales', labelKey: 'nav.sales', permission: 'sales.read' },
  { key: 'finance', group: 'business', href: '/finance', labelKey: 'nav.finance', permission: 'finance.read' },
  { key: 'reports', group: 'business', href: '/reports', labelKey: 'nav.reports', permission: 'reports.read' },
  { key: 'inventory', group: 'business', href: '/inventory', labelKey: 'nav.inventory', permission: 'inventory.read' },
  { key: 'activity', group: 'app', href: '/activity', labelKey: 'activity.title', permission: 'activity.read' },
  { key: 'subscription', group: 'app', href: '/subscription', labelKey: 'nav.subscription', permission: 'subscription.read' },
  { key: 'support', group: 'app', href: '/support', labelKey: 'nav.support', permission: null },
  { key: 'settings', group: 'app', href: '/more', labelKey: 'nav.settings', permission: null },
];

export function visibleMoreItems(granted: readonly Permission[] | null | undefined): MoreItem[] {
  return MORE_ITEMS.filter((item) => can(granted, item.permission));
}

export interface VisibleMoreGroup extends MoreGroup {
  items: MoreItem[];
}

/** Areas that still have at least one item the account may see; an empty area is never drawn. */
export function visibleMoreGroups(granted: readonly Permission[] | null | undefined): VisibleMoreGroup[] {
  const items = visibleMoreItems(granted);
  return MORE_GROUPS.map((group) => ({ ...group, items: items.filter((item) => item.group === group.key) })).filter(
    (group) => group.items.length > 0,
  );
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
