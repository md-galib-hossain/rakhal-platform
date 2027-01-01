"use client"; // list + mutations + dialogs

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Archive, Pencil, Plus, Warehouse } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@/lib/api/errors";
import { Can } from "@/lib/auth/permissions";
import { Badge } from "@rakhal/ui/ui/badge";
import { Button } from "@rakhal/ui/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@rakhal/ui/ui/sheet";
import { FloatingInput } from "@rakhal/ui/ui/floating-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rakhal/ui/ui/select";
import { EmptyState } from "@rakhal/ui/shared/empty-state";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { useSheds } from "../hooks/use-workspace";
import { useCreateShed, useDeleteShed, useUpdateShed } from "../hooks/use-workspace-mutations";
import { shedFormSchema, type ShedFormInput } from "../schemas";
import type { Shed } from "../types";
import { SettingsSection, SettingsSkeleton } from "./settings-ui";
import { Spinner } from "@rakhal/ui/ui/spinner";

const SHED_PURPOSES = ["MILKING", "HEIFER", "DRY", "CALF", "QUARANTINE", "GENERAL"] as const;

/** Settings → Sheds: one card per shed. */
export function ShedsSettingsView() {
  const t = useTranslations("settings.workspace.sheds");
  const sheds = useSheds();
  const deleteShed = useDeleteShed();
  const [dialogTarget, setDialogTarget] = useState<Shed | "new" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Shed | null>(null);
  const rows = sheds.data ?? [];

  const addButton = (
    <Can I="settings.update">
      <Button onClick={() => setDialogTarget("new")} size="sm">
        <Plus aria-hidden />
        {t("add")}
      </Button>
    </Can>
  );

  return (
    <SettingsSection title={t("title")} description={t("intro")} action={addButton}>
      {sheds.isLoading ? (
        <SettingsSkeleton />
      ) : sheds.isError ? (
        <ErrorState description={t("loadError")} onRetry={() => void sheds.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState icon={Warehouse} title={t("empty")} className="rounded-xl border border-dashed border-border py-12" />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col items-start gap-1.5">
                  <h3 className="break-words text-sm font-semibold text-foreground">{row.name}</h3>
                  {row.purpose ? <Badge variant="outline">{t(`purposeValues.${row.purpose}`)}</Badge> : null}
                </div>
                <Can I="settings.update">
                  <div className="-mr-2 -mt-2 flex shrink-0">
                    <Button variant="ghost" size="icon" aria-label={t("editNamed", { name: row.name })} onClick={() => setDialogTarget(row)}>
                      <Pencil aria-hidden />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={t("deactivateNamed", { name: row.name })} onClick={() => setDeleteTarget(row)}>
                      <Archive aria-hidden />
                    </Button>
                  </div>
                </Can>
              </div>
              <dl className="grid grid-cols-2 gap-3 border-t border-border pt-3">
                <div>
                  <dt className="text-xs text-muted-foreground">{t("capacityHeader")}</dt>
                  <dd className="text-sm font-medium text-foreground">{row.capacity ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{t("occupancyHeader")}</dt>
                  <dd className="text-sm font-medium text-foreground">{row.current_count}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}

      <ShedFormDialog
        open={dialogTarget !== null}
        onOpenChange={(open) => !open && setDialogTarget(null)}
        shed={dialogTarget !== "new" ? dialogTarget : null}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title={t("deactivateConfirmTitle", { name: deleteTarget?.name ?? "" })}
        body={t("deactivateConfirmBody")}
        pending={deleteShed.isPending}
        onConfirm={() => {
          if (!deleteTarget) return;
          deleteShed.mutate(deleteTarget.id, {
            onSuccess: () => {
              toast.success(t("deactivatedToast"));
              setDeleteTarget(null);
            },
            onError: (err) => {
              toast.error(err instanceof ApiError ? err.message : t("genericError"));
            },
          });
        }}
      />
    </SettingsSection>
  );
}

function ShedFormDialog({
  open,
  onOpenChange,
  shed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shed: Shed | null;
}) {
  const t = useTranslations("settings.workspace.sheds");
  const createShed = useCreateShed();
  const updateShed = useUpdateShed();
  const form = useForm<ShedFormInput>({
    resolver: zodResolver(shedFormSchema),
    defaultValues: { name: "", code: "", description: "", capacity: "", purpose: "GENERAL" },
  });

  useEffect(() => {
    if (!open) return;
    form.reset(
      shed
        ? {
            name: shed.name,
            code: shed.code ?? "",
            description: shed.description ?? "",
            capacity: shed.capacity != null ? String(shed.capacity) : "",
            purpose: shed.purpose ?? "GENERAL",
          }
        : { name: "", code: "", description: "", capacity: "", purpose: "GENERAL" },
    );
  }, [open, shed, form]);

  async function onSubmit(values: ShedFormInput) {
    try {
      if (shed) {
        await updateShed.mutateAsync({ id: shed.id, input: values });
      } else {
        await createShed.mutateAsync(values);
      }
      toast.success(shed ? t("updatedToast") : t("createdToast"));
      onOpenChange(false);
    } catch (err) {
      form.setError("root", { message: err instanceof ApiError ? err.message : t("genericError") });
    }
  }

  const pending = createShed.isPending || updateShed.isPending;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="inset-y-0 right-0 flex h-full w-full flex-col gap-0 border-0 p-4 shadow-2xl sm:inset-y-2.5 sm:right-2.5 sm:h-[calc(100vh-20px)] sm:w-[calc(100%-20px)] sm:rounded-[20px] sm:border-2 sm:border-border sm:p-5 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{shed ? t("editTitle") : t("addTitle")}</SheetTitle>
          <SheetDescription>{t("dialogDescription")}</SheetDescription>
        </SheetHeader>
        <form onSubmit={form.handleSubmit(onSubmit)} className="mt-4 flex flex-col gap-4" noValidate>
          {form.formState.errors.root ? (
            <p role="alert" className="rounded-md bg-destructive-tint px-3 py-2 text-sm text-destructive">
              {form.formState.errors.root.message}
            </p>
          ) : null}
          <FloatingInput
            id="shed-name"
            label={t("nameLabel")}
            error={form.formState.errors.name?.message}
            {...form.register("name")}
          />
          <FloatingInput
            id="shed-capacity"
            type="number"
            label={t("capacityLabel")}
            error={form.formState.errors.capacity?.message}
            {...form.register("capacity")}
          />
          <Controller
            control={form.control}
            name="purpose"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger aria-label={t("purposeLabel")}>
                  <SelectValue placeholder={t("purposeLabel")} />
                </SelectTrigger>
                <SelectContent>
                  {SHED_PURPOSES.map((p) => (
                    <SelectItem key={p} value={p}>
                      {t(`purposeValues.${p}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FloatingInput id="shed-description" label={t("descriptionLabel")} {...form.register("description")} />
          <SheetFooter className="border-t border-dashed border-border pt-4">
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("save")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  pending: boolean;
  onConfirm: () => void;
}) {
  const t = useTranslations("settings.workspace");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="inset-y-0 right-0 flex h-full w-full flex-col gap-0 border-0 p-4 shadow-2xl sm:inset-y-2.5 sm:right-2.5 sm:h-[calc(100vh-20px)] sm:w-[calc(100%-20px)] sm:rounded-[20px] sm:border-2 sm:border-border sm:p-5 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{body}</SheetDescription>
        </SheetHeader>
        <SheetFooter className="border-t border-dashed border-border pt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button variant="destructive" disabled={pending} onClick={onConfirm}>
            {t("confirm")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
