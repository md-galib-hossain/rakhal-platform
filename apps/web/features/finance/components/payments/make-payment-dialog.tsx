"use client";

import { SettlementDialog } from "./settlement-dialog";
import type { Payable } from "../../types-v2";

/** Pay a supplier bill (a purchase's or an expense's payable). */
export function MakePaymentDialog({ payable, open, onOpenChange }: { payable: Payable | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  return <SettlementDialog kind="PAYABLE" document={payable} open={open} onOpenChange={onOpenChange} />;
}
