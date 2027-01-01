"use client"; // reads the shared "loading" label for screen readers

import { useTranslations } from "next-intl";
import { ListSkeleton } from "@rakhal/ui/shared/list-skeleton";
import { LogoLoader } from "@rakhal/ui/shared/logo-loader";

/** List placeholder with the translated screen-reader label. */
export function ListLoading({ rows, className }: { rows?: number; className?: string }) {
  const t = useTranslations("common");
  return <ListSkeleton label={t("loading")} rows={rows} className={className} />;
}

/** Animated logo with the translated screen-reader label. */
export function PageLoader({ className }: { className?: string }) {
  const t = useTranslations("common");
  return <LogoLoader label={t("loading")} className={className} />;
}
