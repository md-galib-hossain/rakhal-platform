"use client"; // farm selection state

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@rakhal/ui/ui/button";
import type { FarmOption } from "../types";

/** Shown after a sign-in on an account with more than one farm (password or Google). */
export function FarmPicker({ farms, onBack }: { farms: FarmOption[]; onBack: () => void }) {
  const router = useRouter();
  const t = useTranslations("auth");
  const [selecting, setSelecting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // I3: escalates the session already persisted by the sign-in call (real refresh cookie,
  // farmId "") onto the chosen farm via /auth/refresh — no second password submission.
  async function selectFarm(farmId: string) {
    setFormError(null);
    setSelecting(true);
    try {
      const res = await fetch("/api/auth/select-farm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ farmId }),
      });
      const envelope = await res.json();
      if (!envelope.success) throw new ApiError(envelope.code, envelope.message, res.status);
      router.push("/dashboard");
    } catch (err) {
      setSelecting(false);
      setFormError(err instanceof ApiError ? err.message : t("login.genericError"));
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-[60px]">
      <div className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-[28px] font-bold leading-[1.4] text-foreground">{t("farmPicker.title")}</h1>
        <p className="text-base text-muted-foreground">{t("farmPicker.subtitle")}</p>
      </div>
      <div className="flex w-full flex-col gap-4">
        {formError ? (
          <p role="alert" className="rounded-md bg-destructive-tint px-3 py-2 text-sm text-destructive">
            {formError}
          </p>
        ) : null}
        <ul className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
          {farms.map((farm) => (
            <li key={farm.id}>
              <button
                type="button"
                disabled={selecting}
                onClick={() => selectFarm(farm.id)}
                className="flex w-full items-center justify-between rounded-[14px] border border-input bg-card px-4 py-3 text-left transition-colors hover:bg-muted disabled:opacity-50"
              >
                <span className="font-semibold text-foreground">{farm.name}</span>
                <span className="text-sm text-muted-foreground">{farm.role}</span>
              </button>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="ghost"
          className="w-full"
          disabled={selecting}
          onClick={onBack}
        >
          {t("farmPicker.back")}
        </Button>
      </div>
    </div>
  );
}
