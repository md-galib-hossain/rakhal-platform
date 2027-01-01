"use client"; // form state + mutation

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowRightToLine } from "lucide-react";
import { todayLocalIso } from "@/lib/local-date";
import { Button } from "@rakhal/ui/ui/button";
import { DatePicker } from "@rakhal/ui/ui/date-picker";
import { Input } from "@rakhal/ui/ui/input";
import { Label } from "@rakhal/ui/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@rakhal/ui/ui/sheet";
import { MoneyInput } from "@rakhal/ui/shared/money-input";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { PaymentMethodPicker } from "@/components/shared/payment-method-picker";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/types/payment";
import { useIdempotencyKey } from "../hooks/use-idempotency-key";
import { usePayPayable } from "../hooks/use-purchasing";
import { Spinner } from "@rakhal/ui/ui/spinner";

const payFormSchema = z.object({
  amount: z.number().positive(),
  method: z.enum(PAYMENT_METHODS),
  transactionDate: z.string().min(1),
  referenceNumber: z.string().optional(),
});
type PayFormInput = z.infer<typeof payFormSchema>;

/**
 * Pay what is owed on a purchase or an expense (`POST /purchasing/payables/:id/payments`, `purchasing.create`).
 * One atomic call (payment + allocation + ledger) with an `Idempotency-Key`, so a failure can never leave money paid
 * but no payable closed, and a double click or a retry never pays twice. The farm's account is chosen by the server.
 * The amount starts at what is owed and cannot exceed it. The footer is pinned below the scrolling body.
 */
export function PayPayableDialog({
  payableId,
  outstanding,
  open,
  onOpenChange,
}: {
  payableId: string | null;
  outstanding: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open && payableId != null} onOpenChange={onOpenChange}>
      {open && payableId != null ? <PayPayableBody payableId={payableId} outstanding={outstanding} onOpenChange={onOpenChange} /> : null}
    </Sheet>
  );
}

function PayPayableBody({
  payableId,
  outstanding,
  onOpenChange,
}: {
  payableId: string;
  outstanding: number;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("purchasing.payDialog");
  const tMethods = useTranslations("finance.settlementsV2.methodOptions");
  const methodLabels = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, tMethods(method)])) as Record<PaymentMethod, string>;
  const pay = usePayPayable();
  const idempotency = useIdempotencyKey();

  const form = useForm<PayFormInput>({
    resolver: zodResolver(payFormSchema),
    defaultValues: { amount: outstanding, method: "CASH", transactionDate: todayLocalIso(), referenceNumber: "" },
  });

  async function onSubmit(values: PayFormInput) {
    if (values.amount > outstanding + 0.001) {
      form.setError("amount", { message: t("overpay") });
      return;
    }
    try {
      await pay.mutateAsync({
        payableId,
        idempotencyKey: idempotency.current(),
        dto: {
          amount: values.amount,
          method: values.method,
          transactionDate: values.transactionDate,
          referenceNumber: values.referenceNumber?.trim() || undefined,
        },
      });
      toast.success(t("successToast"));
      onOpenChange(false);
    } catch (err) {
      idempotency.handleFailure(err, { genericError: t("genericError"), close: () => onOpenChange(false) });
    }
  }

  return (
    <SheetContent
      showClose={false}
      className="inset-y-2.5 right-2.5 flex h-[calc(100vh-20px)] w-[calc(100%-20px)] max-w-[480px] flex-col gap-0 rounded-[20px] border-2 border-border p-5 shadow-2xl sm:max-w-[480px]"
    >
      <div className="flex items-center justify-between pb-5">
        <SheetTitle className="text-xl font-bold text-foreground">{t("title")}</SheetTitle>
        <button type="button" onClick={() => onOpenChange(false)} aria-label={t("close")} className="flex size-5 items-center justify-center text-foreground transition-opacity hover:opacity-70">
          <ArrowRightToLine className="size-5" aria-hidden />
        </button>
      </div>
      <SheetDescription className="sr-only">{t("description")}</SheetDescription>
      <div className="border-t border-dashed border-border" />

      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 py-4">
          <div className="flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-sm">
            <span className="text-muted-foreground">{t("owed")}</span>
            <MoneyText amount={outstanding} className="font-semibold" />
          </div>

          <Controller
            control={form.control}
            name="amount"
            render={({ field, fieldState }) => (
              <MoneyInput id="pay-amount" label={t("amount")} value={field.value} onChange={(v) => field.onChange(v ?? 0)} onBlur={field.onBlur} error={fieldState.error?.message} />
            )}
          />

          <Controller
            control={form.control}
            name="method"
            render={({ field }) => <PaymentMethodPicker value={field.value} onChange={field.onChange} labels={methodLabels} groupLabel={t("method")} />}
          />

          <Controller
            control={form.control}
            name="transactionDate"
            render={({ field, fieldState }) => (
              <DatePicker id="pay-date" label={t("transactionDate")} value={field.value} onChange={field.onChange} onBlur={field.onBlur} error={fieldState.error?.message} disabledDates={{ after: new Date() }} />
            )}
          />

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="pay-reference">{t("referenceNumber")}</Label>
            <Input id="pay-reference" {...form.register("referenceNumber")} />
          </div>
        </div>

        <div className="border-t border-dashed border-border" />
        <div className="flex gap-3 pt-5">
          <Button type="button" variant="secondary" className="h-12 flex-1" onClick={() => onOpenChange(false)} disabled={pay.isPending}>
            {t("cancel")}
          </Button>
          <Button type="submit" className="h-12 flex-1" disabled={pay.isPending}>
            {pay.isPending ? <Spinner /> : null}
            {t("submit")}
          </Button>
        </div>
      </form>
    </SheetContent>
  );
}
