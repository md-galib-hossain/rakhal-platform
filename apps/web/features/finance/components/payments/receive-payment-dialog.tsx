"use client";

import { SettlementDialog } from "./settlement-dialog";
import type { Receivable } from "../../types-v2";

/** Receive a payment against a sale's balance. The money goes to the sale, so a row with no sale cannot be settled. */
export function ReceivePaymentDialog({ receivable, open, onOpenChange }: { receivable: Receivable | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  return <SettlementDialog kind="RECEIVABLE" document={receivable?.saleId ? { id: receivable.saleId, outstanding: receivable.outstanding } : null} open={open} onOpenChange={onOpenChange} />;
}
