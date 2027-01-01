import { Loader2 } from "lucide-react";
import { cn } from "../../lib/utils";

/** The small in-progress mark for buttons and list footers. Decorative: keep the normal label beside it. */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 shrink-0 animate-spin motion-reduce:animate-none", className)} aria-hidden />;
}
