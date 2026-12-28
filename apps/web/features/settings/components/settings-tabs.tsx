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

/** A centred, horizontal section nav with the chosen section below it. The nav scrolls sideways when it does not fit.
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
    <div className="flex min-w-0 flex-col gap-8">
      <nav aria-label={t("title")} className="min-w-0 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* `w-max` + `mx-auto`: centred when it fits, and still scrollable from the first tab when it does not. */}
        <div className="mx-auto flex w-max gap-1">
          {SETTINGS_TABS.map((key) => {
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
                  "flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  active
                    ? "border-primary font-semibold text-foreground"
                    : "border-transparent font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className={cn("size-4 shrink-0", active && "text-primary")} aria-hidden />
                {t(`tabs.${key}`)}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-10">
        <View />
      </div>
    </div>
  );
}
