"use client"; // form state + mutation

import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { format } from "date-fns";
import { useCan } from "@/lib/auth/permissions";
import { Button } from "@rakhal/ui/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@rakhal/ui/ui/sheet";
import { Input } from "@rakhal/ui/ui/input";
import { Label } from "@rakhal/ui/ui/label";
import { DatePicker } from "@rakhal/ui/ui/date-picker";
import { MoneyInput } from "@rakhal/ui/shared/money-input";
import { PaymentMethodPicker } from "@/components/shared/payment-method-picker";
import { useIdempotencyKey } from "@/features/purchasing/hooks/use-idempotency-key";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/types/payment";
import { AccountPicker } from "../account-picker";
import { useSettlePayment } from "../../hooks/use-finance-v2";
import { settlementSchema, type SettlementInput } from "../../schemas-v2";
import { Spinner } from "@rakhal/ui/ui/spinner";

export interface SettlementDocument {
  /** Sale id for a receivable, payable id for a payable. */
  id: string;
  outstanding: string;
}

/**
 * RAKHAL-358 — Receive Payment (settling a `Receivable`) and Make Payment (settling a `Payable`). One atomic,
 * idempotent call on the document's own payments route, so money is never recorded without being allocated. The
 * amount starts at what is owed and cannot exceed it. The form is mounted only while open, so every opening gets
 * fresh values and a fresh `Idempotency-Key`.
 */
export function SettlementDialog({
  kind,
  document,
  open,
  onOpenChange,
}: {
  kind: "RECEIVABLE" | "PAYABLE";
  document: SettlementDocument | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet open={open && document != null} onOpenChange={onOpenChange}>
      {open && document != null ? <SettlementBody key={document.id} kind={kind} document={document} onOpenChange={onOpenChange} /> : null}
    </Sheet>
  );
}

function SettlementBody({
  kind,
  document,
  onOpenChange,
}: {
  kind: "RECEIVABLE" | "PAYABLE";
  document: SettlementDocument;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations(
    kind === "RECEIVABLE" ? "finance.settlementsV2.receivePaymentDialog" : "finance.settlementsV2.makePaymentDialog",
  );
  const idPrefix = kind === "RECEIVABLE" ? "receive" : "make-payment";
  const tMethods = useTranslations("finance.settlementsV2.methodOptions");
  const methodLabels = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, tMethods(method)])) as Record<PaymentMethod, string>;
  const settlePayment = useSettlePayment(kind);
  const idempotency = useIdempotencyKey();
  // Same permission the server checks on each route; the row actions gate on it too.
  const can = useCan();
  const canRecord = can(kind === "RECEIVABLE" ? "sales.create" : "purchasing.create");

  const form = useForm<SettlementInput>({
    resolver: zodResolver(settlementSchema(Number(document.outstanding), t("overpay"))),
    defaultValues: {
      financialAccountId: "",
      amount: Number(document.outstanding),
      method: "CASH",
      transactionDate: format(new Date(), "yyyy-MM-dd"),
      referenceNumber: "",
      notes: "",
    },
  });

  async function onSubmit(values: SettlementInput) {
    if (!canRecord) return;
    try {
      await settlePayment.mutateAsync({ documentId: document.id, idempotencyKey: idempotency.current(), dto: values });
      toast.success(t("successToast"));
      onOpenChange(false);
    } catch (err) {
      idempotency.handleFailure(err, { genericError: t("genericError"), close: () => onOpenChange(false) });
    }
  }

  return (
    <SheetContent side="right" className="inset-y-0 right-0 flex h-full w-full flex-col gap-0 border-0 p-4 shadow-2xl sm:inset-y-2.5 sm:right-2.5 sm:h-[calc(100vh-20px)] sm:w-[calc(100%-20px)] sm:rounded-[20px] sm:border-2 sm:border-border sm:p-5 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t("title")}</SheetTitle>
          <SheetDescription>{t("description", { outstanding: document.outstanding })}</SheetDescription>
        </SheetHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <Controller
            control={form.control}
            name="financialAccountId"
            render={({ field }) => <AccountPicker value={field.value} onChange={field.onChange} />}
          />

          <Controller
            control={form.control}
            name="amount"
            render={({ field, fieldState }) => (
              <MoneyInput
                id={`${idPrefix}-amount`}
                label={t("amount")}
                value={field.value}
                onChange={(v) => field.onChange(v ?? 0)}
                onBlur={field.onBlur}
                error={fieldState.error?.message}
              />
            )}
          />

          <Controller
            control={form.control}
            name="method"
            render={({ field }) => (
              <PaymentMethodPicker value={field.value} onChange={field.onChange} labels={methodLabels} groupLabel={t("method")} />
            )}
          />

          <Controller
            control={form.control}
            name="transactionDate"
            render={({ field, fieldState }) => (
              <DatePicker label={t("transactionDate")} value={field.value} onChange={field.onChange} error={fieldState.error?.message} />
            )}
          />

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-reference`}>{t("referenceNumber")}</Label>
            <Input id={`${idPrefix}-reference`} {...form.register("referenceNumber")} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-notes`}>{t("notes")}</Label>
            <Input id={`${idPrefix}-notes`} {...form.register("notes")} />
          </div>

          <SheetFooter className="border-t border-dashed border-border pt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={settlePayment.isPending}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={settlePayment.isPending}>
              {settlePayment.isPending ? <Spinner /> : null}
              {t("submit")}
            </Button>
          </SheetFooter>
        </form>
    </SheetContent>
  );
}
