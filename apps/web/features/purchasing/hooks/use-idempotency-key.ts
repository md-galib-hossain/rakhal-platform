"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { newIdempotencyKey } from "../payment-display";

/** The server may have committed the write, or may still be committing it. */
function mayHaveCommitted(err: unknown) {
  if (err instanceof NetworkError) return true;
  return err instanceof ApiError && (err.isServerError || err.code === "IDEMPOTENCY_IN_PROGRESS");
}

/**
 * One `Idempotency-Key` per open dialog, and what to do when the write fails. While the outcome is unknown the key
 * stays, so a retry replays the first result instead of posting twice; it stays for the rest of the dialog, because a
 * later rejection (rate limit, expired session) says nothing about the earlier attempt. A rejection with nothing
 * unknown before it wrote nothing, so the next attempt gets a fresh key. `IDEMPOTENCY_KEY_REUSED` means the form
 * changed after an attempt the server did record: the dialog closes so the next click cannot post it again.
 */
export function useIdempotencyKey() {
  const t = useTranslations("common");
  const ref = useRef<string>(newIdempotencyKey());
  const uncertain = useRef(false);
  return {
    current: () => ref.current,
    handleFailure: (err: unknown, { genericError, close }: { genericError: string; close: () => void }) => {
      if (err instanceof ApiError && err.code === "IDEMPOTENCY_KEY_REUSED") {
        toast.error(t("earlierAttemptMayBeRecorded"));
        close();
        return;
      }
      if (mayHaveCommitted(err)) uncertain.current = true;
      else if (!uncertain.current) ref.current = newIdempotencyKey();
      toast.error(err instanceof ApiError ? err.message : genericError);
    },
  };
}
