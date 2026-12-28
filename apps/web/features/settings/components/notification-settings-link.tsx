"use client"; // click handler drives the shared notification-sheet store

import { useTranslations } from "next-intl";
import { Bell } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { openNotificationSheet } from "@/features/notifications/sheet-store";
import { SettingsCard, SettingsSection } from "./settings-ui";

/** Settings > Notifications. Preferences, delivery channels and Telegram live in the notification sheet's settings
 * view (NV2-F05); this tab is only the entry point that opens it. */
export function NotificationSettingsLink() {
  const t = useTranslations("settings.notifications");

  return (
    <SettingsSection title={t("openInSheetTitle")}>
      <SettingsCard>
        <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-6">
          <p className="text-sm text-muted-foreground">{t("openInSheetDescription")}</p>
          <Button variant="outline" size="sm" className="self-start @lg:shrink-0 @lg:self-auto" onClick={() => openNotificationSheet("settings")}>
            <Bell aria-hidden />
            {t("openInSheet")}
          </Button>
        </div>
      </SettingsCard>
    </SettingsSection>
  );
}
