"use client"; // reads the client session

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { CardSkeleton } from "@rakhal/ui/shared/card-skeleton";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { useCan } from "@/lib/auth/permissions";
import { useSession } from "@/lib/auth/use-session";

/** Every Finance page: `finance.read` (the server enforces it; this says why instead of showing failed panels). */
export function FinanceAccess({ children }: { children: ReactNode }) {
  const t = useTranslations("finance.noAccess");
  const { isLoading } = useSession();
  const can = useCan();
  if (can("finance.read")) return <>{children}</>;
  if (isLoading) return <CardSkeleton lines={4} className="rounded-2xl" />;
  return <EmptyState icon={Lock} title={t("title")} description={t("description")} />;
}
