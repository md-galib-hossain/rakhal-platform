"use client"; // form state + file input + mutation

import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/lib/api/errors";
import { Button } from "@rakhal/ui/ui/button";
import { FormSheet } from "@rakhal/ui/shared/form-sheet";
import { Label } from "@rakhal/ui/ui/label";
import { Textarea } from "@rakhal/ui/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rakhal/ui/ui/select";
import { useSubmitFeedback } from "../hooks/use-support";
import { feedbackFormSchema, type FeedbackFormInput } from "../schemas";
import { SUPPORT_CATEGORIES, type SubmittedFeedback } from "../types";

const DEFAULT_VALUES: FeedbackFormInput = { category: "BUG", message: "" };

/**
 * RFE-048 — Support feedback widget. Opened from the account (avatar) menu; posts to the already-
 * live `POST /feedback` (RAKHAL-242) — any authenticated farm member, no extra permission gate.
 * Screenshot is optional and handled as plain local `useState<File | null>` rather than a
 * react-hook-form field — `<input type="file">` is uncontrolled by nature and this app's other
 * file pickers (`milk-import-dialog.tsx`) follow the same pattern rather than fighting it.
 */
export function FeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("support.feedback");
  const submitFeedback = useSubmitFeedback();
  const [file, setFile] = useState<File | null>(null);
  const [sent, setSent] = useState<SubmittedFeedback | null>(null);
  const router = useRouter();

  const form = useForm<FeedbackFormInput>({
    resolver: zodResolver(feedbackFormSchema),
    defaultValues: DEFAULT_VALUES,
  });

  // A send that finished after the sheet closed must not greet the next open with its success view.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSent(null);
  }

  async function onSubmit(values: FeedbackFormInput) {
    try {
      const ticket = await submitFeedback.mutateAsync({ ...values, file });
      form.reset(DEFAULT_VALUES);
      setFile(null);
      setSent(ticket);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("genericError"));
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      form.reset(DEFAULT_VALUES);
      setFile(null);
      setSent(null);
    }
    onOpenChange(next);
  }

  if (sent) {
    return (
      <FormSheet
        open={open}
        onOpenChange={handleOpenChange}
        title={t("sentTitle")}
        onSubmit={() => {}}
        footer={
          <div className="flex gap-3">
            <Button type="button" variant="secondary" className="h-12 flex-1" onClick={() => handleOpenChange(false)}>
              {t("done")}
            </Button>
            <Button
              type="button"
              className="h-12 flex-1"
              onClick={() => {
                handleOpenChange(false);
                router.push(`/support?ticket=${encodeURIComponent(sent.id)}`);
              }}
            >
              {t("track")}
            </Button>
          </div>
        }
      >
        <div role="status" className="flex flex-col items-center gap-3 py-8 text-center">
          <CheckCircle2 className="size-12 text-success" aria-hidden />
          <p className="text-sm text-muted-foreground">{t("ticketId")}</p>
          <p className="font-mono text-2xl font-bold">{sent.ticket_code}</p>
          <p className="text-sm">{t("sentMessage")}</p>
        </div>
      </FormSheet>
    );
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={handleOpenChange}
      title={t("title")}
      description={t("description")}
      onSubmit={form.handleSubmit(onSubmit)}
      pending={submitFeedback.isPending}
      submitLabel={t("submit")}
      cancelLabel={t("cancel")}
    >
      <div className="flex flex-col gap-1.5">
        <Label>{t("category")}</Label>
        <Controller
          control={form.control}
          name="category"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger aria-label={t("category")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SUPPORT_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {t(`categoryOptions.${c}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="feedback-message">{t("message")}</Label>
        <Textarea id="feedback-message" rows={5} {...form.register("message")} />
        {form.formState.errors.message ? (
          <p className="text-xs text-destructive">{form.formState.errors.message.message}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="feedback-screenshot">{t("screenshot")}</Label>
        <input
          id="feedback-screenshot"
          type="file"
          accept="image/*"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-sm file:font-medium"
        />
      </div>
    </FormSheet>
  );
}
