"use client";

import { useSyncExternalStore } from "react";
import { useCan } from "@/lib/auth/permissions";
import { useSession } from "@/lib/auth/use-session";
import { useSubscription } from "@/features/subscription/hooks/use-subscription";
import { useHasFeature } from "@/features/subscription/hooks/use-subscription-gates";

/** Plan feature that gates preview / create / retry on the backend (`@RequireFeature('reports.generate')`). */
export const REPORTS_GENERATE_FEATURE = "reports.generate";

export interface ReportsAccess {
  /** `reports.read`: list months, open, download. */
  canRead: boolean;
  /** `reports.create` — prepare and retry. */
  canCreate: boolean;
  /** `finance.read` — finance metrics appear in the catalogue/reports only with this. */
  canViewFinance: boolean;
  /**
   * The farm's plan includes `reports.generate` (from `GET /subscription` -> `features`, via
   * `useHasFeature`). False while the subscription is still loading or when the plan lacks it.
   */
  canUseFeature: boolean;
}

/** Single place the Reports UI asks "may this user do X". UX gating only; the backend enforces. */
export function useReportsAccess(): ReportsAccess {
  const can = useCan();
  const hasFeature = useHasFeature();
  return {
    canRead: can("reports.read"),
    canCreate: can("reports.create"),
    canViewFinance: can("finance.read"),
    canUseFeature: hasFeature(REPORTS_GENERATE_FEATURE),
  };
}

const noopSubscribe = () => () => {};

export interface ReportsAccessState extends ReportsAccess {
  /** Session known and hydrated: before this, `canRead` is false only because nothing has loaded. */
  ready: boolean;
  /** Plan is known to lack `reports.generate` (false while loading or when the subscription could not be read). */
  planBlocked: boolean;
}

/** `useReportsAccess` plus the "do we know yet" flags, so the screen never flashes a false no-access state. */
export function useReportsAccessState(): ReportsAccessState {
  const access = useReportsAccess();
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const session = useSession();
  const subscription = useSubscription();
  const ready = mounted && !session.isPending;
  const planKnown = ready && !!session.data && subscription.isSuccess;
  return { ...access, ready, planBlocked: planKnown && !access.canUseFeature };
}
