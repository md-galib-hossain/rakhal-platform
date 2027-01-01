"use client"; // shared by the settings sections (all client views)

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@rakhal/ui/ui/button";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { Spinner } from "@rakhal/ui/ui/spinner";
import { cn } from "@/lib/utils";

/** One settings screen or block: heading + one line of help, an optional action, then cards. */
export function SettingsSection({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id={id} className="text-lg font-semibold text-foreground">
            {title}
          </h2>
          {description ? <p className="max-w-prose text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SettingsCard({
  title,
  className,
  children,
}: {
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("@container overflow-hidden rounded-xl border border-border bg-card", className)}>
      {title ? <h3 className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground sm:px-5">{title}</h3> : null}
      <div className="divide-y divide-border">{children}</div>
    </div>
  );
}

/** Label and help on the left, control on the right; stacks when the card is narrow. */
export function SettingsRow({
  label,
  htmlFor,
  description,
  children,
}: {
  label: string;
  htmlFor?: string;
  description?: string;
  children: React.ReactNode;
}) {
  const Label = htmlFor ? "label" : "p";
  return (
    <div className="flex flex-col gap-2 px-4 py-4 sm:px-5 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-6">
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
          {label}
        </Label>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <div className="w-full min-w-0 @lg:w-72 @lg:shrink-0">{children}</div>
    </div>
  );
}

/** Save footer for a whole settings screen. Save stays off until something changed; the bar floats only then,
 * so it never covers rows while there is nothing to save. */
export function SaveBar({
  dirty,
  pending,
  saveLabel,
  onDiscard,
  onSave,
}: {
  dirty: boolean;
  pending: boolean;
  saveLabel: string;
  onDiscard: () => void;
  /** Omit inside a `<form>`: the button then submits it. */
  onSave?: () => void;
}) {
  const t = useTranslations("settings.common");
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-popover px-4 py-3 sm:px-5",
        dirty && "sticky bottom-3 z-10",
      )}
    >
      <p role="status" className="text-sm text-muted-foreground">
        {dirty ? t("unsavedChanges") : t("noChanges")}
      </p>
      <div className="ml-auto flex gap-2">
        {dirty ? (
          <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onDiscard}>
            {t("discard")}
          </Button>
        ) : null}
        <Button type={onSave ? "button" : "submit"} size="sm" disabled={!dirty || pending} onClick={onSave}>
          {pending ? <Spinner /> : null}
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

export function ReadOnlyNotice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-lg bg-muted px-4 py-3 text-sm font-medium text-muted-foreground">{children}</p>;
}

/** Loading placeholder shaped like a settings card. */
export function SettingsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-card" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-6 px-4 py-4 sm:px-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-10 w-1/2 max-w-72" />
        </div>
      ))}
    </div>
  );
}
