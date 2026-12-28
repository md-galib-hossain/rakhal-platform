import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { LocaleProvider } from "@rakhal/ui/lib/locale";
import en from "@/i18n/messages/en.json";
import { subscriptionApi } from "../../api";
import type { PublicPlan, SubscriptionSummary } from "../../types";
import { BillingSettingsView } from "./billing-settings-view";

let search = "";
let permissions: string[] = ["*"];
const replace = vi.fn();
const assign = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@/lib/auth/use-session", () => ({ useSession: () => ({ data: { permissions } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn() } }));
vi.mock("../../api", () => ({
  subscriptionApi: {
    current: vi.fn(),
    plans: vi.fn(),
    invoices: vi.fn(),
    checkout: vi.fn(),
    consentStatus: vi.fn(),
    acceptConsent: vi.fn(),
    farmProfile: vi.fn(),
    updateProfile: vi.fn(),
    previewCheckout: vi.fn(),
    scheduleDowngrade: vi.fn(),
    cancelScheduledDowngrade: vi.fn(),
  },
}));

const api = vi.mocked(subscriptionApi);

function plan(id: string, name: string, monthly_price: number): PublicPlan {
  return {
    id,
    name,
    description: null,
    monthly_price,
    yearly_price: monthly_price * 10,
    limits: { max_cattle: 50, max_farm_members: 5 },
    features: ["a"],
  };
}
const PLANS = [plan("free", "Free", 0), plan("pro", "Pro", 500), plan("max", "Max", 900)];

const SUB: SubscriptionSummary = {
  status: "ACTIVE",
  plan_id: "pro",
  plan_name: "Pro",
  expires_at: "2027-01-31T00:00:00.000Z",
  features: [],
  limits: { max_cattle: 50, max_farm_members: 5 },
  usage: { cattle: 1, farm_members: 1 },
  pending_plan_id: null,
  pending_plan_name: null,
  pending_effective_at: null,
};

const INVOICE = {
  id: "inv1",
  invoice_number: "INV-1",
  plan_id: "pro",
  billing_period: "MONTHLY" as const,
  currency: "BDT",
  subtotal: 500,
  discount_total: 0,
  referral_credit_applied: 0,
  tax_rate: 0,
  tax_amount: 0,
  total: 500,
  status: "PAID" as const,
  paid_at: "2026-12-01T00:00:00.000Z",
  created_at: "2026-12-01T00:00:00.000Z",
};

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider messages={en} locale="en">
        <LocaleProvider locale="en">
          <BillingSettingsView />
        </LocaleProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const consent = () => screen.findByRole("checkbox");

describe("BillingSettingsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    search = "";
    permissions = ["*"];
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, assign } });
    api.current.mockResolvedValue(SUB);
    api.plans.mockResolvedValue(PLANS);
    api.invoices.mockResolvedValue({ items: [INVOICE], meta: { hasNextPage: false, endCursor: null } } as never);
    api.consentStatus.mockResolvedValue({ documents: [], all_accepted: false });
    api.acceptConsent.mockResolvedValue({ documents: [], all_accepted: true });
    api.farmProfile.mockResolvedValue({ farm_id: "f", farm_name: "Demo", phone: null, address: null });
  });

  it("marks the current plan, switches price with the period, and names the invoice's plan", async () => {
    renderView();
    expect(await button("Current plan")).toBeDisabled();
    const max = screen.getByRole("listitem", { name: "Max" });
    expect(within(max).getByText("Recommended")).toBeInTheDocument();
    expect(within(max).getByText(/900/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Yearly" }));
    expect(within(max).getByText(/9,000/)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Download: INV-1" })).toHaveAttribute(
      "href",
      "/api/billing/invoices/inv1/receipt",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps one card dark when the farm is already on the top plan", async () => {
    api.current.mockResolvedValue({ ...SUB, plan_id: "max", plan_name: "Max" });
    renderView();
    expect(await button("Current plan")).toBeDisabled();
    expect(screen.getByRole("listitem", { name: "Max" })).toHaveClass("bg-sidebar");
    expect(screen.getByRole("listitem", { name: "Pro" })).not.toHaveClass("bg-sidebar");
    expect(screen.queryByText("Recommended")).not.toBeInTheDocument();
  });

  it("checks out a paid plan inline behind consent, with a coupon preview and no amount sent", async () => {
    api.previewCheckout.mockResolvedValue({
      plan_id: "max",
      billing_period: "MONTHLY",
      currency: "BDT",
      subtotal: 900,
      discount_total: 100,
      estimated_credit_applied: 0,
      tax_rate: 0,
      tax_amount: 0,
      total: 800,
    });
    api.checkout.mockResolvedValue({
      invoice: { ...INVOICE, status: "PENDING" },
      checkout: { provider: "bkash", provider_payment_id: "p", redirect_url: "https://pay.test/x" },
      idempotent: false,
    });
    renderView();

    fireEvent.click(await button("Upgrade to Max"));
    const heading = await screen.findByRole("heading", { name: "Checkout" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Continue to bKash" });
    expect(submit).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Coupon code (optional)"), { target: { value: " SAVE " } });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText(/800/)).toBeInTheDocument();
    expect(api.previewCheckout).toHaveBeenCalledWith({ planId: "max", billingPeriod: "MONTHLY", couponCode: "SAVE" });

    fireEvent.click(await consent());
    fireEvent.click(submit);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.test/x"));
    expect(api.acceptConsent).toHaveBeenCalled();
    expect(api.checkout).toHaveBeenCalledWith({ planId: "max", billingPeriod: "MONTHLY", couponCode: "SAVE" });
  });

  it("goes back to the plans and returns focus to the chosen plan", async () => {
    renderView();
    fireEvent.click(await button("Upgrade to Max"));
    fireEvent.click(await button("Back to plans"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Upgrade to Max" })).toHaveFocus());
  });

  it("schedules a downgrade without ever starting a checkout", async () => {
    api.scheduleDowngrade.mockResolvedValue({
      pending_plan_id: "free",
      pending_plan_name: "Free",
      pending_billing_period: "MONTHLY",
      effective_at: SUB.expires_at!,
    });
    renderView();
    fireEvent.click(await button("Switch to Free"));
    expect(await screen.findByText("No charge today.")).toBeInTheDocument();
    fireEvent.click(await consent());
    fireEvent.click(screen.getByRole("button", { name: "Schedule switch" }));
    await waitFor(() => expect(api.scheduleDowngrade).toHaveBeenCalledWith({ planId: "free", billingPeriod: "MONTHLY" }));
    expect(await button("Upgrade to Max")).toBeInTheDocument();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("collects the farm profile before activating the Free plan", async () => {
    api.current.mockResolvedValue({ ...SUB, status: "NONE", plan_id: null, plan_name: null, expires_at: null });
    api.updateProfile.mockResolvedValue({ farm_id: "f", farm_name: "Demo", phone: "01712345678", address: "Savar" });
    api.checkout.mockResolvedValue({ invoice: { ...INVOICE, total: 0 }, checkout: null, idempotent: false });
    renderView();

    expect(await screen.findByText("No active plan")).toBeInTheDocument();
    fireEvent.click(await button("Choose Free"));
    fireEvent.click(await consent());
    const submit = screen.getByRole("button", { name: "Activate Plan" });
    fireEvent.click(submit);
    expect(await screen.findByText("Enter the farm address")).toBeInTheDocument();
    expect(api.checkout).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "01712345678" } });
    fireEvent.change(screen.getByLabelText("Address"), { target: { value: "Savar" } });
    fireEvent.click(submit);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith({ planId: "free", billingPeriod: "MONTHLY" }));
    expect(api.updateProfile).toHaveBeenCalledWith({ phone: "01712345678", address: "Savar", farm_name: undefined });
  });

  it("confirms a bKash return and goes back to a clean URL", async () => {
    search = "tab=billing&status=success";
    renderView();
    expect(await screen.findByRole("heading", { name: "Payment confirmed" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to Settings" }));
    expect(replace).toHaveBeenCalledWith("/settings?tab=billing");
  });

  it("reports a failed bKash return even while the current plan is active", async () => {
    search = "status=failed";
    renderView();
    expect(await screen.findByRole("heading", { name: en.billing.return.gatewayFailed })).toBeInTheDocument();
    expect(screen.queryByText("Payment confirmed")).not.toBeInTheDocument();
  });

  it("shows a non-owner the plans without any way to buy", async () => {
    permissions = ["subscription.read"];
    search = "status=success";
    renderView();
    expect(await screen.findByRole("listitem", { name: "Max" })).toBeInTheDocument();
    await screen.findByText("Current Plan:");
    expect(screen.queryByRole("button", { name: /upgrade|switch|choose|current plan|renew/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Payment confirmed")).not.toBeInTheDocument();
  });
});
