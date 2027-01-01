import { cn } from "../../lib/utils";
import { Skeleton } from "../ui/skeleton";

export interface ListSkeletonProps {
  /** Read by screen readers; nothing is shown as text. */
  label: string;
  rows?: number;
  className?: string;
}

/** Placeholder rows for dropdown, sheet and panel lists. */
export function ListSkeleton({ label, rows = 3, className }: ListSkeletonProps) {
  return (
    <div role="status" aria-busy="true" className={cn("flex w-full flex-col gap-2 p-2", className)}>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-8 w-full motion-reduce:animate-none" />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
