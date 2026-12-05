"use client"; // react-query mutation hooks

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/client";
import type { BulkBody, BulkResponse } from "./bulk-model";

/** RAKHAL-489 — `POST /animal-events/bulk` (`?dryRun=true` writes nothing and returns who is eligible). */
export const bulkEventsApi = {
  submit(body: BulkBody, dryRun: boolean, idempotencyKey?: string): Promise<BulkResponse> {
    return apiFetch<BulkResponse>("/animal-events/bulk", {
      method: "POST",
      body,
      ...(dryRun ? { searchParams: { dryRun: true } } : {}),
      ...(!dryRun && idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
    });
  },
};

/** Sends the chunks one after another; a failed chunk stops the run. */
async function submitAll(bodies: BulkBody[], dryRun: boolean, idempotencyKey?: string): Promise<BulkResponse[]> {
  const out: BulkResponse[] = [];
  for (let i = 0; i < bodies.length; i += 1) {
    const key = !dryRun && idempotencyKey ? (bodies.length > 1 ? `${idempotencyKey}-${i}` : idempotencyKey) : undefined;
    out.push(await bulkEventsApi.submit(bodies[i], dryRun, key));
  }
  return out;
}

export function useBulkDryRun() {
  return useMutation({ mutationFn: (bodies: BulkBody[]) => submitAll(bodies, true) });
}

export type BulkRecordInput = BulkBody[] | { bodies: BulkBody[]; idempotencyKey?: string };

export function useBulkRecord() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BulkRecordInput) => {
      const bodies = Array.isArray(input) ? input : input.bodies;
      const idempotencyKey = Array.isArray(input) ? undefined : input.idempotencyKey;
      return submitAll(bodies, false, idempotencyKey);
    },
    onSettled: () => {
      for (const key of ["cattle", "events", "reproduction", "health", "healthcare", "tasks", "dashboard", "inventory", "finance", "milk"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}
