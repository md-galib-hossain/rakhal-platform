"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useInfiniteCursorList } from "@/lib/hooks/use-infinite-cursor-list";
import { supportApi } from "../api";
import type { CreateFeedbackInput } from "../types";

const TICKETS_KEY = ["support", "tickets"] as const;
/** Short: a reply can land at any time and the notification link should show it. */
const STALE_TIME = 15_000;

export function useTickets() {
  return useInfiniteCursorList(TICKETS_KEY, supportApi.listTickets, { staleTime: STALE_TIME });
}

export function useTicket(id: string | null) {
  return useQuery({
    queryKey: ["support", "ticket", id],
    queryFn: () => supportApi.getTicket(id as string),
    enabled: !!id,
    staleTime: STALE_TIME,
  });
}

export function useSubmitFeedback() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateFeedbackInput) => supportApi.submitFeedback(input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: TICKETS_KEY }),
  });
}
