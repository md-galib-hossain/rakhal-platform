"use client"; // confirm + mutation

import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@rakhal/ui/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@rakhal/ui/ui/dialog";
import { useRecordRoundStep } from "../hooks/use-health";
import { Spinner } from "@rakhal/ui/ui/spinner";

export type RecordStepTarget = { columnKey: string; title: string; count: number };

/** "Record all" for one step of a course: the server records the planned medicine and dose for every animal that has it
 * late or due today (not only the rows on screen). To leave animals out or change a dose, "Choose animals" opens the
 * batch form instead. */
export function RecordStepDialog({
  roundKey,
  target,
  onClose,
  onChoose,
}: {
  roundKey: string;
  target: RecordStepTarget | null;
  onClose: () => void;
  onChoose: (columnKey: string) => void;
}) {
  const t = useTranslations("health.recordStep");
  const record = useRecordRoundStep();

  async function recordNow() {
    if (!target) return;
    try {
      const { recorded, failed } = await record.mutateAsync({ roundKey, columnKey: target.columnKey });
      if (recorded > 0) toast.success(t("recorded", { count: recorded }));
      if (failed.length > 0) toast.error(t("failed", { count: failed.length, message: failed[0].message }));
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("error"));
    }
  }

  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && !record.isPending && onClose()}>
      {target ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("title", { step: target.title })}</DialogTitle>
            <DialogDescription>{t("description", { count: target.count })}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button type="button" className="h-11" disabled={record.isPending} onClick={() => void recordNow()}>
              {record.isPending ? <Spinner /> : null}
              {t("confirm", { count: target.count })}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={record.isPending}
              onClick={() => {
                onChoose(target.columnKey);
                onClose();
              }}
            >
              {t("choose")}
            </Button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
