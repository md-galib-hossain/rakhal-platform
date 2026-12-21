"use client";

import { useRef } from "react";
import { NetworkError } from "@/lib/api/errors";
import { newIdempotencyKey } from "../payment-display";

/**
 * One `Idempotency-Key` per open dialog. A retry after a lost response (`NetworkError`: the server may have
 * committed) reuses the key, so it replays the first result instead of posting twice; any answer from the server
 * (a validation error, a conflict) means nothing was posted, so the next attempt gets a fresh key.
 */
export function useIdempotencyKey() {
  const ref = useRef<string>(newIdempotencyKey());
  return {
    current: () => ref.current,
    afterFailure: (err: unknown) => {
      if (!(err instanceof NetworkError)) ref.current = newIdempotencyKey();
    },
  };
}
