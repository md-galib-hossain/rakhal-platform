"use client"; // next-themes + locale mutation

import { useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { useUpdateLanguage } from "@/features/profile/hooks/use-update-language";
import { type Locale, locales } from "@/lib/constants/i18n";
import { cn } from "@/lib/utils";
import { SettingsSection } from "./settings-ui";
import preview from "./theme-preview.module.css";

const THEMES = ["light", "dark", "system"] as const;

const emptySubscribe = () => () => {};

/** Theme and language, using the same providers as the topbar and user menu. */
export function AppearanceSettingsView() {
  const t = useTranslations("settings.appearance");
  const tTheme = useTranslations("theme");
  const tProfile = useTranslations("profile");
  const { theme, setTheme } = useTheme();
  // next-themes only knows the chosen theme on the client.
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
  const locale = useLocale() as Locale;
  const updateLanguage = useUpdateLanguage();

  return (
    <>
      <SettingsSection title={t("themeTitle")} description={t("themeDescription")}>
        <div role="radiogroup" aria-label={t("themeTitle")} className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((value) => (
            <ChoiceCard
              key={value}
              name="theme"
              value={value}
              checked={mounted && theme === value}
              label={tTheme(value)}
              onSelect={() => setTheme(value)}
            >
              <div aria-hidden className="flex h-24 overflow-hidden rounded-lg border border-border">
                {value !== "dark" ? <Miniature scheme={preview.light} /> : null}
                {value !== "light" ? <Miniature scheme={preview.dark} /> : null}
              </div>
            </ChoiceCard>
          ))}
        </div>
      </SettingsSection>

      <SettingsSection title={t("languageTitle")} description={t("languageDescription")}>
        <div role="radiogroup" aria-label={t("languageTitle")} className="grid gap-3 sm:grid-cols-2">
          {locales.map((value) => (
            <ChoiceCard
              key={value}
              name="language"
              value={value}
              checked={locale === value}
              disabled={updateLanguage.isPending}
              label={t(`languages.${value}`)}
              onSelect={() =>
                updateLanguage.mutate(value === "bn" ? "BN" : "EN", {
                  onError: () => toast.error(tProfile("languageUpdateFailed")),
                })
              }
            />
          ))}
        </div>
      </SettingsSection>
    </>
  );
}

/** A native radio dressed as a card, so arrow keys and screen readers work as usual. */
function ChoiceCard({
  name,
  value,
  checked,
  disabled,
  label,
  onSelect,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled?: boolean;
  label: string;
  onSelect: () => void;
  children?: React.ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer flex-col gap-3 rounded-xl border bg-card p-3 transition-colors has-[:disabled]:cursor-wait has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
        checked ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted",
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onSelect} className="sr-only" />
      {children}
      <span className="flex min-h-6 items-center justify-between gap-2 px-1 text-sm font-medium text-foreground">
        {label}
        {checked ? <Check className="size-4 text-primary" aria-hidden /> : null}
      </span>
    </label>
  );
}

/** A tiny app screen drawn in one scheme, whatever theme is active. */
function Miniature({ scheme }: { scheme: string | undefined }) {
  return (
    <div className={cn("flex flex-1 gap-1.5 p-2", preview.page, scheme)}>
      <div className={cn("w-1/4 rounded", preview.rail)} />
      <div className="flex flex-1 flex-col gap-1.5">
        <div className={cn("h-2 w-2/3 rounded-full", preview.ink)} />
        <div className={cn("flex flex-1 flex-col justify-between rounded border p-1.5", preview.card)}>
          <div className={cn("h-1.5 w-3/4 rounded-full", preview.line)} />
          <div className={cn("h-1.5 w-1/2 rounded-full", preview.line)} />
          <div className={cn("h-2.5 w-1/3 self-end rounded", preview.accent)} />
        </div>
      </div>
    </div>
  );
}
