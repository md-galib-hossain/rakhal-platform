"use client"; // forms + mutations + dialogs

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { MoreHorizontal, Plus } from "lucide-react";
import { ApiError } from "@/lib/api/errors";
import { Can, useCan } from "@/lib/auth/permissions";
import { Button } from "@rakhal/ui/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@rakhal/ui/ui/card";
import { Checkbox } from "@rakhal/ui/ui/checkbox";
import { Label } from "@rakhal/ui/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@rakhal/ui/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@rakhal/ui/ui/dropdown-menu";
import { Skeleton } from "@rakhal/ui/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@rakhal/ui/ui/table";
import { CardSkeleton } from "@rakhal/ui/shared/card-skeleton";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { SupplierFormDialog } from "@/features/suppliers/components/supplier-form-dialog";
import { useModuleSettings, useSuppliers } from "../hooks/use-workspace";
import { useDeleteSupplier, useUpdateMilkSessions } from "../hooks/use-workspace-mutations";
import { MILK_SESSION_KEYS, type MilkSessionKey, type Supplier } from "../types";

function normalizeSessions(sessions: readonly string[] | undefined): MilkSessionKey[] {
  const set = new Set((sessions ?? []).map((s) => s.toLowerCase()));
  return MILK_SESSION_KEYS.filter((key) => set.has(key));
}

function sameSessionSet(a: readonly MilkSessionKey[], b: readonly MilkSessionKey[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((item) => setB.has(item));
}

export function ModulesSettingsView() {
  return (
    <div className="flex flex-col gap-10">
      <MilkingSessionsSection />
      <SuppliersSection />
    </div>
  );
}

function MilkingSessionsSection() {
  const t = useTranslations("settings.modules.milkSessions");
  const can = useCan();
  const canManage = can("settings.milk-sessions-manage");
  const modules = useModuleSettings(canManage);
  const updateSessions = useUpdateMilkSessions();
  const [draft, setDraft] = useState<MilkSessionKey[] | null>(null);

  const serverSessions = useMemo(
    () => normalizeSessions(modules.data?.milk.active_sessions),
    [modules.data?.milk.active_sessions],
  );

  if (!canManage) {
    return null;
  }

  if (modules.isLoading) {
    return <CardSkeleton lines={4} />;
  }

  if (modules.isError) {
    return <ErrorState description={t("loadError")} onRetry={() => void modules.refetch()} />;
  }

  const selected = draft ?? serverSessions;
  const isDirty = draft !== null && !sameSessionSet(draft, serverSessions);
  const isOnlyOneLeft = selected.length <= 1;

  function handleToggle(session: MilkSessionKey, checked: boolean) {
    if (!checked && selected.length <= 1) {
      return;
    }
    const nextSet = new Set(selected);
    if (checked) {
      nextSet.add(session);
    } else {
      nextSet.delete(session);
    }
    setDraft(MILK_SESSION_KEYS.filter((key) => nextSet.has(key)));
  }

  async function handleSave() {
    if (selected.length === 0) return;
    try {
      await updateSessions.mutateAsync({ active_sessions: selected });
      setDraft(null);
      toast.success(t("savedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("saveError"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {MILK_SESSION_KEYS.map((session) => {
            const isChecked = selected.includes(session);
            const isLockedLast = isChecked && isOnlyOneLeft;
            const id = `milk-session-${session}`;
            return (
              <div
                key={session}
                className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5"
              >
                <Checkbox
                  id={id}
                  checked={isChecked}
                  disabled={isLockedLast || updateSessions.isPending}
                  onCheckedChange={(checked) => handleToggle(session, checked === true)}
                />
                <Label htmlFor={id} className="flex-1 cursor-pointer text-sm font-medium">
                  {t(session)}
                </Label>
              </div>
            );
          })}
        </div>
        {isOnlyOneLeft && (
          <p className="text-xs text-muted-foreground">{t("minOneHint")}</p>
        )}
      </CardContent>
      <CardFooter className="border-t border-border pt-4">
        <Button
          size="sm"
          disabled={!isDirty || selected.length === 0 || updateSessions.isPending}
          onClick={() => void handleSave()}
        >
          {updateSessions.isPending ? t("saving") : t("save")}
        </Button>
      </CardFooter>
    </Card>
  );
}

function SuppliersSection() {
  const t = useTranslations("settings.modules.suppliers");
  const suppliers = useSuppliers();
  const deleteSupplier = useDeleteSupplier();
  const [dialogTarget, setDialogTarget] = useState<Supplier | "new" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);

  if (suppliers.isLoading) {
    return (
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  if (suppliers.isError) {
    return <ErrorState description={t("loadError")} onRetry={() => suppliers.refetch()} />;
  }

  const rows = suppliers.data?.suppliers ?? [];

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">{t("title")}</h2>
        <Can I="settings.update">
          <Button onClick={() => setDialogTarget("new")} className="gap-1.5" size="sm">
            <Plus className="size-4" aria-hidden />
            {t("add")}
          </Button>
        </Can>
      </div>

      {rows.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("nameHeader")}</TableHead>
              <TableHead>{t("contactHeader")}</TableHead>
              <TableHead>{t("categoryHeader")}</TableHead>
              <TableHead>{t("paymentTermsHeader")}</TableHead>
              <TableHead>{t("actionsHeader")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-medium text-foreground">{row.name}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {[row.contact, row.phone].filter(Boolean).join(" · ") || "—"}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{row.category ?? "—"}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{row.payment_terms ?? "—"}</TableCell>
                <TableCell>
                  <Can I="settings.update">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8">
                          <MoreHorizontal className="size-4" aria-hidden />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setDialogTarget(row)}>{t("edit")}</DropdownMenuItem>
                        <DropdownMenuItem onClick={() => setDeleteTarget(row)} className="text-destructive">
                          {t("deactivate")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </Can>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <SupplierFormDialog
        open={dialogTarget !== null}
        onOpenChange={(open) => !open && setDialogTarget(null)}
        supplier={dialogTarget !== "new" ? dialogTarget : null}
      />

      <Sheet open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <SheetContent side="right" className="inset-y-0 right-0 flex h-full w-full flex-col gap-0 border-0 p-4 shadow-2xl sm:inset-y-2.5 sm:right-2.5 sm:h-[calc(100vh-20px)] sm:w-[calc(100%-20px)] sm:rounded-[20px] sm:border-2 sm:border-border sm:p-5 sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{t("deactivateConfirmTitle", { name: deleteTarget?.name ?? "" })}</SheetTitle>
            <SheetDescription>{t("deactivateConfirmBody")}</SheetDescription>
          </SheetHeader>
          <SheetFooter className="border-t border-dashed border-border pt-4">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={deleteSupplier.isPending}
              onClick={() => {
                if (!deleteTarget) return;
                deleteSupplier.mutate(deleteTarget.id, {
                  onSuccess: () => {
                    toast.success(t("deactivatedToast"));
                    setDeleteTarget(null);
                  },
                  onError: (err) => {
                    toast.error(err instanceof ApiError ? err.message : t("genericError"));
                  },
                });
              }}
            >
              {t("confirm")}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </section>
  );
}
