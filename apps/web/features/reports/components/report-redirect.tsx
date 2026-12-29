"use client"; // needs the report's period, which only the authenticated client fetch knows

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { useReport } from "../hooks/use-report";

/** Old `/reports/[id]` links (notifications): open the report's month. Unknown ids land on the newest month. */
export function ReportRedirect({ id }: { id: string }) {
  const router = useRouter();
  const { data, isError } = useReport(id);
  const month = data?.period.startDate.slice(0, 7);

  useEffect(() => {
    if (month) router.replace(`/reports?month=${month}`);
    else if (isError) router.replace("/reports");
  }, [month, isError, router]);

  return <Skeleton className="h-64 w-full" role="status" aria-busy="true" />;
}
