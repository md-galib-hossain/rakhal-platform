"use client"; // the checkout form: coupon, profile completion, downgrade confirmation, consent

import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@rakhal/ui/ui/button";
import { Input } from "@rakhal/ui/ui/input";
import { Checkbox } from "@rakhal/ui/ui/checkbox";
import { MoneyText } from "@rakhal/ui/shared/money-text";
import { DateText } from "@/components/shared/date-text";
import { ApiError } from "@/lib/api/errors";
import {
  useAcceptConsent,
  useCheckout,
  useConsentStatus,
  useFarmProfile,
  usePlans,
  usePreviewCheckout,
  useScheduleDowngrade,
  useUpdateFarmProfile,
} from "../../hooks/use-billing";
import { useSubscription } from "../../hooks/use-subscription";
import { checkoutSchema, profileCompletionSchema, type CheckoutFormValues, type ProfileCompletionFormValues } from "../../schemas";
import type { BillingPeriod, PreviewCheckoutResult, PublicPlan } from "../../types";
import { activePlanId, priceFor } from "./plan-utils";
import { Spinner } from "@rakhal/ui/ui/spinner";

interface PanelProps {
  planId: string;
  period: BillingPeriod;
  onClose: () => void;
}

/**
 * Takes the plan cards' place once a plan is picked. Which form it shows follows the plan:
 *  - cheaper or same price than the current one: confirm a switch at renewal. It never charges.
 *  - Free: complete the farm's phone/address (`PATCH /billing/profile`) before the ৳0 checkout.
 *  - paid: optional coupon with a server-priced preview, then checkout (bKash redirect).
 * The client never sends an amount; the server computes every total.
 */
export function CheckoutPanel({ planId, period, onClose }: PanelProps) {
  const t = useTranslations("billing");
  const plans = usePlans().data ?? [];
  const { data: sub } = useSubscription();
  const consentQuery = useConsentStatus();
  const acceptConsent = useAcceptConsent();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const form = useForm<CheckoutFormValues>({
    resolver: zodResolver(checkoutSchema),
    defaultValues: { planId, billingPeriod: period, couponCode: "", consent: false },
  });
  const consentChecked = useWatch({ control: form.control, name: "consent" });
  const alreadyConsented = consentQuery.data?.all_accepted ?? false;

  useEffect(() => {
    if (alreadyConsented) form.setValue("consent", true);
  }, [alreadyConsented, form]);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const plan = plans.find((p) => p.id === planId);
  if (!plan) return null;
  const current = plans.find((p) => p.id === activePlanId(sub));
  const isDowngrade = !!current && current.id !== plan.id && plan.monthly_price <= current.monthly_price;
  const kind = isDowngrade ? "downgrade" : plan.name === "Free" ? "profile" : "coupon";
  const canContinue = alreadyConsented || consentChecked;

  async function ensureConsent() {
    if (!alreadyConsented) await acceptConsent.mutateAsync();
  }

  const consentField = alreadyConsented ? null : (
    <label className="flex items-start gap-2 text-sm text-foreground">
      <Checkbox
        checked={consentChecked}
        onCheckedChange={(v) => form.setValue("consent", v === true)}
        className="mt-0.5"
      />
      <span>{t("planPicker.consent")}</span>
    </label>
  );

  const shared = { plan, period, canContinue, consentField, ensureConsent, onClose, consentPending: acceptConsent.isPending };
  const title = { downgrade: t("planPicker.downgrade.title"), profile: t("profile.title"), coupon: t("checkout.title") }[kind];

  return (
    <section aria-labelledby="checkout-heading" className="rounded-xl border border-border bg-card">
      <div className="flex flex-col items-start gap-2 border-b border-border px-4 py-3 sm:px-5">
        <Button type="button" variant="ghost" size="sm" onClick={onClose} className="-ml-3">
          <ArrowLeft aria-hidden />
          {t("checkout.back")}
        </Button>
        <div className="flex flex-col gap-1">
          <h3 id="checkout-heading" ref={headingRef} tabIndex={-1} className="scroll-mt-28 text-base font-semibold text-foreground outline-none">
            {title}
          </h3>
          <p className="text-sm text-muted-foreground">
            {plan.name} · <MoneyText amount={priceFor(plan, period)} />{" "}
            {t(period === "MONTHLY" ? "planPicker.perMonth" : "planPicker.perYear")}
          </p>
        </div>
      </div>

      <div className="flex max-w-lg flex-col gap-4 px-4 py-4 sm:px-5">
        {kind === "downgrade" && current ? (
          <DowngradeConfirm {...shared} current={current} form={form} />
        ) : kind === "profile" ? (
          <ProfileForm {...shared} />
        ) : (
          <CouponForm {...shared} form={form} />
        )}
      </div>
    </section>
  );
}

interface StageProps {
  plan: PublicPlan;
  period: BillingPeriod;
  canContinue: boolean;
  consentField: React.ReactNode;
  consentPending: boolean;
  ensureConsent: () => Promise<void>;
  onClose: () => void;
}

type CheckoutForm = ReturnType<typeof useForm<CheckoutFormValues>>;

function PrimaryAction({ pending, disabled, children }: { pending: boolean; disabled: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" disabled={disabled || pending} className="w-full sm:w-auto sm:self-start">
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
      {children}
    </Button>
  );
}

function useErrorToast() {
  const t = useTranslations("billing");
  return (err: unknown) => toast.error(err instanceof ApiError ? err.message : t("planPicker.error"));
}

function DowngradeConfirm({
  plan,
  period,
  canContinue,
  consentField,
  onClose,
  current,
  form,
}: StageProps & { current: PublicPlan; form: CheckoutForm }) {
  const t = useTranslations("billing");
  const { data: sub } = useSubscription();
  const scheduleDowngrade = useScheduleDowngrade();
  const showError = useErrorToast();

  async function onConfirm() {
    try {
      const result = await scheduleDowngrade.mutateAsync({ planId: plan.id, billingPeriod: period });
      toast.success(t("planPicker.downgrade.scheduledToast", { plan: result.pending_plan_name }));
      onClose();
    } catch (err) {
      showError(err);
    }
  }

  return (
    <form onSubmit={form.handleSubmit(onConfirm)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 rounded-lg bg-muted p-4 text-sm text-foreground">
        <p>{t("planPicker.downgrade.description", { currentPlan: current.name, targetPlan: plan.name })}</p>
        <p>
          {t("planPicker.downgrade.keepCurrent", { plan: current.name })}{" "}
          {sub?.expires_at ? <DateText date={sub.expires_at} className="font-semibold" /> : null}
        </p>
        <p className="text-muted-foreground">{t("planPicker.downgrade.switchThen", { plan: plan.name })}</p>
        <p className="font-semibold text-primary-text">{t("planPicker.downgrade.noChargeToday")}</p>
      </div>
      {consentField}
      <PrimaryAction pending={scheduleDowngrade.isPending} disabled={!canContinue}>
        {t("planPicker.downgrade.confirm")}
      </PrimaryAction>
    </form>
  );
}

function ProfileForm({ plan, period, canContinue, consentField, consentPending, ensureConsent, onClose }: StageProps) {
  const t = useTranslations("billing");
  const checkout = useCheckout();
  const updateProfile = useUpdateFarmProfile();
  const farm = useFarmProfile(true).data;
  const showError = useErrorToast();
  // Only ask for the farm name if the farm has none yet (Farm.name is required at creation, so this is rare).
  const needsFarmName = !!farm && !farm.farm_name;

  const form = useForm<ProfileCompletionFormValues>({
    resolver: zodResolver(profileCompletionSchema),
    defaultValues: { phone: "", farmName: "", address: "" },
  });
  const { errors } = form.formState;

  useEffect(() => {
    if (farm) form.reset({ phone: farm.phone ?? "", farmName: farm.farm_name, address: farm.address ?? "" });
  }, [farm, form]);

  async function onSubmit(values: ProfileCompletionFormValues) {
    if (needsFarmName && !values.farmName?.trim()) {
      form.setError("farmName", { message: t("profile.farmNameRequired") });
      return;
    }
    try {
      await ensureConsent();
      await updateProfile.mutateAsync({
        phone: values.phone,
        address: values.address,
        farm_name: needsFarmName ? values.farmName?.trim() : undefined,
      });
      const result = await checkout.mutateAsync({ planId: plan.id, billingPeriod: period });
      if (result.invoice.status === "PAID") {
        toast.success(t("planPicker.activated"));
        onClose();
        return;
      }
      toast.error(t("planPicker.pendingError"));
    } catch (err) {
      showError(err);
    }
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t("profile.description")}</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="billing-phone" className="text-sm font-medium text-foreground">{t("profile.phoneLabel")}</label>
        <Input
          id="billing-phone"
          type="tel"
          placeholder={t("profile.phonePlaceholder")}
          {...form.register("phone")}
          aria-invalid={!!errors.phone}
        />
        {errors.phone ? <p role="alert" className="text-xs text-destructive-text">{t("profile.phoneError")}</p> : null}
      </div>
      {needsFarmName ? (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="billing-farm-name" className="text-sm font-medium text-foreground">{t("profile.farmNameLabel")}</label>
          <Input
            id="billing-farm-name"
            placeholder={t("profile.farmNamePlaceholder")}
            {...form.register("farmName")}
            aria-invalid={!!errors.farmName}
          />
          {errors.farmName ? <p role="alert" className="text-xs text-destructive-text">{errors.farmName.message}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="billing-address" className="text-sm font-medium text-foreground">{t("profile.addressLabel")}</label>
        <Input
          id="billing-address"
          placeholder={t("profile.addressPlaceholder")}
          {...form.register("address")}
          aria-invalid={!!errors.address}
        />
        {errors.address ? <p role="alert" className="text-xs text-destructive-text">{t("profile.addressError")}</p> : null}
      </div>
      <p className="text-xs text-muted-foreground">{t("profile.editableNote")}</p>
      {consentField}
      <PrimaryAction
        pending={updateProfile.isPending || checkout.isPending || consentPending}
        disabled={!canContinue}
      >
        {t("planPicker.submitFree")}
      </PrimaryAction>
    </form>
  );
}

function CouponForm({
  plan,
  period,
  canContinue,
  consentField,
  consentPending,
  ensureConsent,
  onClose,
  form,
}: StageProps & { form: CheckoutForm }) {
  const t = useTranslations("billing");
  const checkout = useCheckout();
  const previewCheckout = usePreviewCheckout();
  const showError = useErrorToast();
  const [preview, setPreview] = useState<PreviewCheckoutResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const couponCode = useWatch({ control: form.control, name: "couponCode" }) ?? "";
  const coupon = form.register("couponCode", {
    onChange: () => {
      setPreview(null);
      setPreviewError(null);
    },
  });

  async function onApplyCoupon() {
    const code = couponCode.trim();
    if (!code) return;
    setPreviewError(null);
    try {
      setPreview(await previewCheckout.mutateAsync({ planId: plan.id, billingPeriod: period, couponCode: code }));
    } catch (err) {
      setPreview(null);
      setPreviewError(err instanceof ApiError ? err.message : t("coupon.invalid"));
    }
  }

  async function onSubmit() {
    try {
      await ensureConsent();
      const trimmed = couponCode.trim();
      const result = await checkout.mutateAsync({ planId: plan.id, billingPeriod: period, couponCode: trimmed || undefined });
      const redirectUrl = result.checkout && "redirect_url" in result.checkout ? result.checkout.redirect_url : null;
      if (redirectUrl) {
        toast.loading(t("planPicker.redirecting"));
        window.location.assign(redirectUrl);
        return;
      }
      if (result.invoice.status === "PAID") {
        toast.success(t("planPicker.activated"));
        onClose();
        return;
      }
      toast.error(t("planPicker.pendingError"));
    } catch (err) {
      showError(err);
    }
  }

  const listPrice = priceFor(plan, period);

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="billing-coupon" className="text-sm font-medium text-foreground">{t("planPicker.coupon")}</label>
        <div className="flex gap-2">
          <Input
            id="billing-coupon"
            placeholder={t("coupon.placeholder")}
            {...coupon}
            // Enter in the coupon field applies the code; it must not start the payment.
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void onApplyCoupon();
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0"
            onClick={() => void onApplyCoupon()}
            disabled={!couponCode.trim() || previewCheckout.isPending}
          >
            {previewCheckout.isPending ? <Spinner /> : null}
            {t("coupon.apply")}
          </Button>
        </div>
        {previewError ? <p role="alert" className="text-xs text-destructive-text">{previewError}</p> : null}
      </div>

      <dl aria-live="polite" className="flex flex-col gap-1.5 rounded-lg bg-muted p-4 text-sm tabular-nums">
        <SummaryRow label={t("coupon.subtotal")}>
          <MoneyText amount={preview?.subtotal ?? listPrice} />
        </SummaryRow>
        {preview && preview.discount_total > 0 ? (
          <SummaryRow label={t("coupon.discount")} className="text-primary-text">
            -<MoneyText amount={preview.discount_total} />
          </SummaryRow>
        ) : null}
        {preview && preview.tax_amount > 0 ? (
          <SummaryRow label={t("coupon.tax")}>
            <MoneyText amount={preview.tax_amount} />
          </SummaryRow>
        ) : null}
        <SummaryRow label={t("coupon.total")} className="border-t border-border pt-1.5 font-semibold text-foreground">
          <MoneyText amount={preview?.total ?? listPrice} />
        </SummaryRow>
      </dl>

      {consentField}
      <PrimaryAction pending={checkout.isPending || consentPending} disabled={!canContinue}>
        {t("planPicker.submit")}
      </PrimaryAction>
    </form>
  );
}

function SummaryRow({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className ?? "text-muted-foreground"}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
