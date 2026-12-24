import type { QueryClient } from "@tanstack/react-query";

/** Every query root that shows money, so one write (or one that may have been written) refreshes all of them. */
const MONEY_ROOTS = ["finance", "sales", "purchasing", "buyers", "dashboard", "suppliers"];

export function invalidateMoneyQueries(queryClient: QueryClient) {
  for (const root of MONEY_ROOTS) void queryClient.invalidateQueries({ queryKey: [root] });
}
