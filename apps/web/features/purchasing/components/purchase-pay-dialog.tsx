"use client"; // loads the purchase's payable id on demand and opens the shared pay sheet

import { usePurchase } from "../hooks/use-purchasing";
import type { PurchaseListRow } from "../types";
import { PayPayableDialog } from "./pay-payable-dialog";

/**
 * "Pay" on a purchase row. The list row carries the derived `outstanding` but not the payable's id, which comes from
 * `GET /purchasing/purchases/:id` (`payable` embedded), loaded only while the dialog is open. The amount offered is the
 * row's server-derived `outstanding`, never recomputed here; the payment itself is the atomic purchasing route.
 */
export function PurchasePayDialog({
  purchase,
  open,
  onOpenChange,
}: {
  purchase: PurchaseListRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const detail = usePurchase(open ? purchase?.id : undefined);
  return (
    <PayPayableDialog
      payableId={detail.data?.payable?.id ?? null}
      outstanding={purchase ? Number(purchase.outstanding) : 0}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}
