"use client"; // TanStack Query infinite feed hook

import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { dedupeById, shouldRetryInfinite } from "@/lib/hooks/use-infinite-cursor-list";
import { eventsApi, type FarmEventItem, type FarmEventsQuery } from "../api";

const PAGE_SIZE = 30;

/** Farm-wide animal events feed (`GET /animal-events`), cursor-paged, newest first. */
export function useFarmEvents(query: FarmEventsQuery) {
  const route = useInfiniteQuery({
    queryKey: ["events", "farm", query],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      eventsApi.farmFeed(query, pageParam, PAGE_SIZE),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage, _all, lastParam, allParams) => {
      if (!lastPage.meta.hasNextPage) return undefined;
      const next = lastPage.meta.endCursor ?? undefined;
      return !next || next === lastParam || allParams.includes(next) ? undefined : next;
    },
    staleTime: 30_000,
    retry: shouldRetryInfinite,
  });

  const items = useMemo(
    () => dedupeById(route.data?.pages.flatMap((page) => page.items) ?? []),
    [route.data],
  );

  const hasLoaded = (route.data?.pages.length ?? 0) > 0;
  return {
    items,
    isLoading: route.isLoading,
    isError: route.isError && !hasLoaded,
    refetch: () => void route.refetch(),
    hasNextPage: Boolean(route.hasNextPage),
    isFetchingNextPage: route.isFetchingNextPage,
    isNextPageError: route.isError && hasLoaded,
    fetchNextPage: () => void route.fetchNextPage(),
  };
}

export type { FarmEventItem, FarmEventsQuery };
