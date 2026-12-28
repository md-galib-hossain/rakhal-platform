"use client"; // URL-synced tab state (nuqs)

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { parseAsStringEnum, useQueryState } from "nuqs";
import { Bell, BellRing, Building2, CreditCard, Palette, Users, Warehouse } from "lucide-react";
import { cn } from "@/lib/utils";
import { BillingSettingsView } from "@/features/subscription/components/billing/billing-settings-view";
import { AppearanceSettingsView } from "./appearance-settings-view";
import { FollowUpRulesView } from "./follow-up-rules-view";
import { NotificationSettingsLink } from "./notification-settings-link";
import { ShedsSettingsView } from "./sheds-settings-view";
import { TeamSettingsView } from "./team-settings-view";
import { WorkspaceSettingsView } from "./workspace-settings-view";
import { SETTINGS_TABS, type SettingsTabKey } from "../types";

const TAB_KEYS = [...SETTINGS_TABS] as [SettingsTabKey, ...SettingsTabKey[]];

const TABS: Record<SettingsTabKey, { icon: React.ComponentType<{ className?: string }>; view: React.ComponentType }> = {
  workspace: { icon: Building2, view: WorkspaceSettingsView },
  sheds: { icon: Warehouse, view: ShedsSettingsView },
  team: { icon: Users, view: TeamSettingsView },
  followUps: { icon: BellRing, view: FollowUpRulesView },
  appearance: { icon: Palette, view: AppearanceSettingsView },
  notifications: { icon: Bell, view: NotificationSettingsLink },
  billing: { icon: CreditCard, view: BillingSettingsView },
};

const GROUPS = [
  { key: "farm", tabs: ["workspace", "sheds", "team", "followUps"] },
  { key: "preferences", tabs: ["appearance", "notifications"] },
  { key: "billing", tabs: ["billing"] },
] as const satisfies readonly { key: string; tabs: readonly SettingsTabKey[] }[];

/** Grouped settings navigation + the chosen section. A rail on wide screens, a scrolling row of pills below `lg`.
 * An unknown `?tab=` (such as the removed `modules`) falls back to General. */
export function SettingsTabs() {
  const t = useTranslations("settings");
  // The bKash return lands with `?status=` and may carry no `tab`; only the billing view reads it.
  const searchParams = useSearchParams();
  const [fallback] = useState<SettingsTabKey>(() => (searchParams.has("status") ? "billing" : "workspace"));
  const [tab, setTab] = useQueryState("tab", parseAsStringEnum<SettingsTabKey>(TAB_KEYS).withDefault(fallback));
  const activeRef = useRef<HTMLButtonElement>(null);
  const View = TABS[tab].view;

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab]);

  return (
    <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-label={t("title")} className="min-w-0 lg:sticky lg:top-4 lg:self-start">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 py-1 lg:mx-0 lg:flex-col lg:gap-5 lg:overflow-visible lg:p-0">
          {GROUPS.map((group) => (
            <div key={group.key} role="group" aria-labelledby={`settings-group-${group.key}`} className="flex gap-1 lg:flex-col">
              <p id={`settings-group-${group.key}`} className="hidden px-3 pb-1 text-xs font-semibold text-muted-foreground lg:block">
                {t(`nav.groups.${group.key}`)}
              </p>
              {group.tabs.map((key) => {
                const Icon = TABS[key].icon;
                const active = tab === key;
                return (
                  <button
                    key={key}
                    ref={active ? activeRef : undefined}
                    type="button"
                    onClick={() => void setTab(key)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:min-h-10 lg:w-full lg:whitespace-normal",
                      active
                        ? "bg-primary/10 font-semibold text-foreground"
                        : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className={cn("size-4 shrink-0", active && "text-primary")} aria-hidden />
                    {t(`tabs.${key}`)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </nav>

      <div className="flex min-w-0 max-w-3xl flex-col gap-10">
        <View />
      </div>
    </div>
  );
}
