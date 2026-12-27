/**
 * SubscriptionScreen (T-20261227-galib-01) over a scripted fetch: plan cards and labels, owner vs member, the bKash
 * flow (consent, idempotency key, invoice read), free activation, scheduled downgrade, and Bangla at 200% font.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { act } from 'react';
import { Linking } from 'react-native';
import { ToastProvider } from '../components/feedback/Toast.tsx';
import { fail, ok, sessionReply, type Handler, type Reply } from '../test-utils/auth-harness.tsx';
import { mount, restoreMount, type MountOptions } from '../test-utils/mount.tsx';
import { syncHarness } from '../test-utils/sync-harness.tsx';
import { SubscriptionScreen } from './SubscriptionScreen.tsx';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

afterEach(async () => {
  await act(async () => {});
  restoreMount();
});

const ALL = ['cattle.module', 'milk.module', 'tasks.module'];
const PLANS = [
  { id: 'free', name: 'Free', monthly_price: 0, yearly_price: 0, limits: { max_cattle: 20, max_farm_members: 2 }, features: ALL },
  { id: 'starter', name: 'Starter', monthly_price: 1000, yearly_price: 10000, limits: { max_cattle: 100, max_farm_members: 5 }, features: [...ALL, 'finance.module'] },
  { id: 'pro', name: 'Pro', monthly_price: 2500, yearly_price: 25000, limits: { max_cattle: null, max_farm_members: null }, features: [...ALL, 'finance.module', 'reports.generate'] },
];
const SUB = (status: string, planId: string) => ({
  status,
  plan_id: planId,
  plan_name: PLANS.find((p) => p.id === planId)?.name,
  expires_at: '2027-02-01T00:00:00.000Z',
  limits: { max_cattle: 100, max_farm_members: 5 },
  usage: { cattle: 42, farm_members: 3 },
  pending_plan_name: null,
  pending_effective_at: null,
});

interface Sent {
  method: string;
  path: string;
  body: Record<string, unknown> | undefined;
}

interface Setup {
  permissions?: string[];
  subscription?: ReturnType<typeof SUB>;
  consented?: boolean;
  invoiceStatus?: string;
  checkout?: Reply;
}

async function open(setup: Setup = {}, view: MountOptions = {}) {
  const sent: Sent[] = [];
  const invoice = { id: 'i1', total: 1000, status: 'PENDING', billing_period: 'MONTHLY', plan_id: 'starter' };
  const handler: Handler = (url, body, method) => {
    if (url.endsWith('/auth/refresh')) return sessionReply(1);
    if (url.endsWith('/auth/me')) return ok({ permissions: setup.permissions ?? ['*'] });
    if (url.endsWith('/farms')) return ok([{ id: 'farm-1', name: 'Demo Farm', slug: 'demo-farm', role: 'OWNER' }]);
    if (method !== 'GET') {
      sent.push({ method, path: url.replace('https://api.test/api/v1', ''), body });
      if (url.endsWith('/billing/checkout')) {
        return setup.checkout ?? ok({ invoice, checkout: { redirect_url: 'https://bkash.test/pay' }, idempotent: false });
      }
      return ok({});
    }
    if (url.includes('/plans')) return ok(PLANS);
    if (url.endsWith('/subscription')) return ok(setup.subscription ?? SUB('ACTIVE', 'starter'));
    if (url.includes('/billing/invoices/i1')) return ok({ ...invoice, status: setup.invoiceStatus ?? 'PAID' });
    if (url.includes('/billing/invoices')) return ok([]);
    if (url.endsWith('/legal/consent')) return ok({ all_accepted: setup.consented ?? true, documents: [] });
    if (url.endsWith('/legal/documents')) return ok([{ id: 'd1', title: 'Terms of Service', content: 'Terms text' }]);
    if (url.endsWith('/settings/farm')) return ok({ phone: null, address: null });
    return ok([]);
  };
  const h = syncHarness({ handler });
  await mount(
    <h.Tree>
      <ToastProvider>
        <SubscriptionScreen />
      </ToastProvider>
    </h.Tree>,
    view,
  );
  return { sent };
}

async function press(testID: string): Promise<void> {
  await fireEvent.press(screen.getByTestId(testID));
  await act(async () => {});
}

const ready = () => waitFor(() => expect(screen.getByTestId('plan-starter')).toBeTruthy());
const label = (testID: string) => screen.getByTestId(testID).props.accessibilityLabel as string;
const canSubmit = () =>
  waitFor(() => expect(screen.getByTestId('checkout-submit').props.accessibilityState.disabled).toBe(false));
const errorText = (text: string) => waitFor(() => expect(screen.getByTestId('checkout-error').props.children).toBe(text));

describe('SubscriptionScreen', () => {
  it('shows each plan with its prices, what it lacks and the farm standing', async () => {
    await open();
    await ready();
    expect(label('plan-starter-yearly')).toBe('Starter, Yearly plan, ৳10,000/year, Save 17%');
    expect(screen.getByTestId('plan-starter-current')).toBeTruthy();
    expect(label('plan-starter-reports.generate-no')).toBe('Not included: Reports, also scheduled');
    expect(label('plan-pro-reports.generate-yes')).toBe('Included: Reports, also scheduled');
    expect(screen.getByText('42 of 100')).toBeTruthy();
    expect(screen.getByLabelText('Cattle: 42 of 100')).toBeTruthy();
  });

  it('a member without subscription.manage gets no price buttons', async () => {
    await open({ permissions: ['subscription.read'] });
    await ready();
    expect(screen.queryByTestId('plan-starter-monthly')).toBeNull();
    expect(screen.queryByTestId('plan-free-choose')).toBeNull();
    expect(screen.getByText('Only the farm owner can change the plan.')).toBeTruthy();
  });

  it('pays with bKash: consent first, one checkout, then the invoice decides', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { sent } = await open({ consented: false, invoiceStatus: 'PENDING' });
    await ready();
    await press('plan-pro-monthly');
    await waitFor(() => expect(screen.getByTestId('checkout-agree')).toBeTruthy());

    await press('checkout-submit');
    await errorText('Accept the terms to continue.');
    expect(sent).toHaveLength(0);

    await press('checkout-agree');
    await press('checkout-submit');
    await waitFor(() => expect(openURL).toHaveBeenCalledWith('https://bkash.test/pay'));
    expect(sent.map((s) => s.path)).toEqual(['/legal/consent', '/billing/checkout']);
    expect(sent[1]!.body).toEqual({ planId: 'pro', billingPeriod: 'MONTHLY' });

    await press('checkout-submit');
    await waitFor(() => expect(screen.getByText('The payment is not confirmed yet.')).toBeTruthy());
  });

  it('waits on the same invoice when the server replays a checkout, and can start again', async () => {
    await open({ checkout: ok({ invoice: { id: 'i1', total: 2500, status: 'PENDING' }, checkout: null, idempotent: true }) });
    await ready();
    await press('plan-pro-monthly');
    await canSubmit();
    await press('checkout-submit');
    await waitFor(() => expect(screen.getByTestId('checkout-waiting')).toBeTruthy());
    await press('checkout-start-again');
    expect(screen.queryByTestId('checkout-waiting')).toBeNull();
  });

  it('warns that going free now drops the current plan', async () => {
    await open({ subscription: SUB('TRIALING', 'starter') });
    await ready();
    await press('plan-free-choose');
    expect(screen.getByTestId('checkout-replace-note')).toBeTruthy();
  });

  it('says so when the server has no payment gateway', async () => {
    await open({
      checkout: ok({ invoice: { id: 'i1', total: 2500, status: 'PENDING' }, checkout: { provider_configured: false } }),
    });
    await ready();
    await press('plan-pro-monthly');
    await canSubmit();
    await press('checkout-submit');
    await errorText('Online payment is not available right now.');
  });

  it('shows the server message when checkout is refused', async () => {
    await open({ checkout: fail(409, 'The Free plan has already been activated for this farm') });
    await ready();
    await press('plan-pro-yearly');
    await canSubmit();
    await press('checkout-submit');
    await errorText('The Free plan has already been activated for this farm');
  });

  it('a cheaper plan on an active farm is scheduled, not charged', async () => {
    const { sent } = await open({ subscription: SUB('ACTIVE', 'pro') });
    await ready();
    await press('plan-starter-monthly');
    expect(screen.getByTestId('checkout-schedule-note')).toBeTruthy();
    await press('checkout-submit');
    await waitFor(() => expect(sent.map((s) => s.path)).toEqual(['/billing/downgrade/schedule']));
  });

  it('the free plan asks for phone and address, then saves them before checkout', async () => {
    const { sent } = await open({
      subscription: SUB('TRIALING', 'starter'),
      checkout: ok({ invoice: { id: 'i1', total: 0, status: 'PAID' }, checkout: null }),
    });
    await ready();
    await press('plan-free-choose');
    await waitFor(() => expect(screen.getByTestId('checkout-phone')).toBeTruthy());
    await canSubmit();
    await press('checkout-submit');
    expect(sent).toHaveLength(0);
    await fireEvent.changeText(screen.getByTestId('checkout-phone'), '01700000000');
    await fireEvent.changeText(screen.getByTestId('checkout-address'), 'Bogura');
    await act(async () => {});
    await press('checkout-submit');
    await waitFor(() => expect(sent.map((s) => s.path)).toEqual(['/billing/profile', '/billing/checkout']));
  });

  it('reads in Bangla with Bangla digits in dark at 200% font', async () => {
    await open({}, { locale: 'bn', digits: 'beng', scheme: 'dark', fontScale: 2 });
    await ready();
    expect(label('plan-starter-yearly')).toBe('Starter, বার্ষিক প্ল্যান, ৳১০,০০০/বছর, ১৭% সাশ্রয়');
    expect(label('plan-starter-reports.generate-no')).toBe('নেই: রিপোর্ট, নির্ধারিত সময়েও');
  });
});
