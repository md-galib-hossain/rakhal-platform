"use client"; // form + mutation

import { useCallback, useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ApiError } from "@/lib/api/errors";
import { Can, useCan } from "@/lib/auth/permissions";
import { Input } from "@rakhal/ui/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@rakhal/ui/ui/select";
import { ErrorState } from "@rakhal/ui/shared/error-state";
import { DISTRICTS, districtByName } from "@/features/farm/districts";
import { useFarmSettings } from "../hooks/use-workspace";
import { useUpdateFarm } from "../hooks/use-workspace-mutations";
import { updateFarmSchema, type UpdateFarmInput } from "../schemas";
import { timezoneOptions } from "../timezones";
import type { FarmSettings } from "../types";
import { ReadOnlyNotice, SaveBar, SettingsCard, SettingsRow, SettingsSection, SettingsSkeleton } from "./settings-ui";

function toFormValues(farm: FarmSettings): UpdateFarmInput {
  return {
    timezone: farm.timezone,
    farm_name: farm.farm_name,
    description: farm.description ?? "",
    division: farm.division ?? "",
    district: farm.district ?? "",
    upazila: farm.upazila ?? "",
    operational_purpose: farm.operational_purpose ?? "",
  };
}

/** Settings → General: the farm profile. */
export function WorkspaceSettingsView() {
  const t = useTranslations("settings.workspace.farm");
  const tCommon = useTranslations("settings.common");
  const mayUpdate = useCan()("settings.update");
  const farm = useFarmSettings();
  // The server lets only the owner save.
  const canEdit = mayUpdate && farm.data?.can_edit !== false;
  const locale = useLocale();
  const updateFarm = useUpdateFarm();
  const form = useForm<UpdateFarmInput>({
    resolver: zodResolver(updateFarmSchema),
    defaultValues: {
      farm_name: "",
      description: "",
      division: "",
      district: "",
      upazila: "",
      operational_purpose: "",
      timezone: "Asia/Dhaka",
    },
  });
  const { isDirty, errors } = form.formState;

  // A background refetch must not wipe what the user is typing.
  const fill = useCallback(
    (data: FarmSettings) => form.reset(toFormValues(data), { keepDirtyValues: true }),
    [form],
  );
  useEffect(() => {
    if (farm.data) fill(farm.data);
  }, [farm.data, fill]);

  async function onSubmit(values: UpdateFarmInput) {
    try {
      await updateFarm.mutateAsync(values);
      form.reset(values);
      toast.success(t("savedToast"));
    } catch (err) {
      form.setError("root", { message: err instanceof ApiError ? err.message : t("genericError") });
    }
  }

  const textRow = (name: "division" | "district" | "upazila" | "operational_purpose" | "description", label: string) => (
    <SettingsRow label={label} htmlFor={`workspace-${name}`}>
      <Input id={`workspace-${name}`} error={errors[name]?.message} {...form.register(name)} />
    </SettingsRow>
  );

  return (
    <SettingsSection title={t("title")} description={t("intro")}>
      {farm.isLoading ? (
        <SettingsSkeleton rows={5} />
      ) : farm.isError ? (
        <ErrorState description={t("loadError")} onRetry={() => void farm.refetch()} />
      ) : (
        <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          {!canEdit ? <ReadOnlyNotice>{tCommon("readOnly")}</ReadOnlyNotice> : null}
          {errors.root ? (
            <p role="alert" className="rounded-lg bg-destructive-tint px-4 py-3 text-sm text-destructive">
              {errors.root.message}
            </p>
          ) : null}
          <fieldset disabled={!canEdit || updateFarm.isPending} className="flex min-w-0 flex-col gap-4">
            <SettingsCard title={t("detailsTitle")}>
              <SettingsRow label={t("farmName")} htmlFor="workspace-farm-name">
                <Input id="workspace-farm-name" error={errors.farm_name?.message} {...form.register("farm_name")} />
              </SettingsRow>
              <SettingsRow label={t("farmId")} description={t("farmIdHint")}>
                <p className="break-all font-mono text-sm text-muted-foreground">{farm.data?.farm_id}</p>
              </SettingsRow>
              {textRow("operational_purpose", t("purpose"))}
              {textRow("description", t("description"))}
            </SettingsCard>

            <SettingsCard title={t("locationTitle")}>
              {textRow("division", t("division"))}
              <SettingsRow label={t("district")} htmlFor="workspace-district">
                {/* Suggestions from the 64 districts; choosing one fills the division. */}
                <Input
                  id="workspace-district"
                  list="workspace-districts"
                  error={errors.district?.message}
                  {...form.register("district", {
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                      const known = districtByName(event.target.value);
                      if (known) form.setValue("division", known.division, { shouldDirty: true });
                    },
                  })}
                />
                <datalist id="workspace-districts">
                  {DISTRICTS.map((d) => (
                    <option key={d.name} value={d.name}>
                      {locale === "bn" ? d.bn : d.name}
                    </option>
                  ))}
                </datalist>
              </SettingsRow>
              {textRow("upazila", t("upazila"))}
            </SettingsCard>

            <SettingsCard title={t("regionalTitle")}>
              <SettingsRow label={t("timezone")} description={t("timezoneHint")}>
                <Controller
                  control={form.control}
                  name="timezone"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger aria-label={t("timezone")}>
                        <SelectValue placeholder={t("timezone")} />
                      </SelectTrigger>
                      <SelectContent>
                        {timezoneOptions(farm.data?.timezone).map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </SettingsRow>
            </SettingsCard>
          </fieldset>
          <Can I="settings.update">
            <SaveBar
              dirty={isDirty}
              pending={updateFarm.isPending}
              saveLabel={t("save")}
              savingLabel={t("saving")}
              onDiscard={() => farm.data && form.reset(toFormValues(farm.data))}
            />
          </Can>
        </form>
      )}
    </SettingsSection>
  );
}
