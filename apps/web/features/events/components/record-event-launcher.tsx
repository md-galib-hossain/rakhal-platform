"use client"; // owns the chosen-animal state

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { CattlePicker } from "@/components/shared/cattle-picker";
import { FormSheet } from "@rakhal/ui/shared/form-sheet";
import { useCattleDetail } from "@/features/cattle/hooks/use-cattle";
import { EventPicker } from "@/features/events/components/event-picker/event-picker";
import { EventFormPanel } from "@/features/events/components/form/event-form-panel";
import type { EventKey } from "@/features/events/types";

export interface RecordEventLauncherProps {
  /** Event to record once an animal is chosen; `null` opens EventPicker after picking an animal when `open` is true. */
  eventKey: EventKey | null;
  /** Optional explicit open state for animal-first -> event-picker -> form flow (used on `/events`). */
  open?: boolean;
  onClose: () => void;
}

/**
 * Animal-first entry for page-level "Report sickness" / "Record treatment" / "Record Event" buttons: pick the animal,
 * then either open `EventPicker` (when `eventKey` is null) or jump straight to `EventFormPanel`. Back returns to the
 * previous step; Save closes everything.
 */
export function RecordEventLauncher({ eventKey, open, onClose }: RecordEventLauncherProps) {
  const t = useTranslations("events.launcher");
  const [cattleId, setCattleId] = useState<string | undefined>(undefined);
  const [pickedKey, setPickedKey] = useState<EventKey | null>(null);
  const { data: cattle, isError } = useCattleDetail(cattleId);
  // Between picking an animal and its record arriving (1-2 s) the chooser stays up, locked, with a spinner.
  const loading = Boolean(cattleId) && !cattle && !isError;
  const isOpen = open ?? eventKey !== null;
  const activeEventKey = eventKey ?? pickedKey;

  const close = () => {
    setCattleId(undefined);
    setPickedKey(null);
    onClose();
  };

  return (
    <>
      <FormSheet
        open={isOpen && (!cattleId || !cattle)}
        onOpenChange={(next) => !next && close()}
        title={t("chooseAnimalTitle")}
        description={t("chooseAnimalHint")}
        onSubmit={close}
        footer={<span />}
      >
        <div className="flex flex-col gap-3">
          <CattlePicker placeholder={t("chooseAnimal")} value={cattleId} disabled={loading} onValueChange={(id) => setCattleId(id)} />
          {loading ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              {t("loadingAnimal")}
            </p>
          ) : null}
        </div>
      </FormSheet>
      {isOpen && cattleId && cattle && !activeEventKey ? (
        <EventPicker
          open
          onOpenChange={(next) => {
            if (!next) setCattleId(undefined);
          }}
          animal={cattle}
          onPick={(key) => setPickedKey(key)}
        />
      ) : null}
      {isOpen && activeEventKey && cattleId && cattle ? (
        <EventFormPanel
          key={`${activeEventKey}-${cattleId}`}
          eventKey={activeEventKey}
          cattle={cattle}
          onBack={() => {
            if (eventKey) setCattleId(undefined);
            else setPickedKey(null);
          }}
          onDone={close}
        />
      ) : null}
    </>
  );
}
