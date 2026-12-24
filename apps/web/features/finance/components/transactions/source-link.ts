import { format } from "date-fns";

/**
 * Where a transaction's reference leads. The API's `source.href` names per-document pages the web app does not
 * have, so this goes to the existing list page, narrowed to the transaction's day (and to the invoice number for a
 * sale). `null` renders the reference as plain text.
 */
export function sourceLink(type: string, reference: string | null, transactionDate: string): string | null {
  const day = format(new Date(transactionDate), "yyyy-MM-dd");
  const range = `preset=custom&from=${day}&to=${day}`;
  switch (type) {
    case "SALE":
      return `/sales?tab=invoices${reference ? `&invoice=${encodeURIComponent(reference)}` : ""}&${range}`;
    case "PURCHASE":
      return `/purchasing?${range}`;
    case "EXPENSE":
      return `/purchasing?tab=expenses&${range}`;
    case "FEED_MIXTURE_FINALIZE":
    case "FEED_CONCENTRATE_FINALIZE":
      return "/feed";
    default:
      return null;
  }
}
