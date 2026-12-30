/** Billing reads (T-20261227-galib-01). Online only: nothing here is queued or cached. */
import { useCallback } from 'react';
import { useLoaded, type Loaded } from '../sales/useSales.ts';
import {
  parseConsent,
  parseDocuments,
  parseFarmProfile,
  parseInvoices,
  parsePlans,
  parseSubscription,
  type Invoice,
  type LegalDocument,
  type Plan,
  type Subscription,
} from './subscription-model.ts';

const NONE = {};
const INVOICE_QUERY = { limit: 10, sortOrder: 'desc' };

export function useBilling(enabled: boolean) {
  const plans: Loaded<Plan[]> = useLoaded('/plans', NONE, parsePlans, enabled, 'plans');
  const subscription: Loaded<Subscription> = useLoaded('/subscription', NONE, parseSubscription, enabled, 'subscription');
  const invoices: Loaded<Invoice[]> = useLoaded('/billing/invoices', INVOICE_QUERY, parseInvoices, enabled, 'invoices');

  const { reload: reloadSubscription, refresh: refreshSubscription } = subscription;
  const { reload: reloadInvoices, refresh: refreshInvoices } = invoices;
  const { refresh: refreshPlans } = plans;

  return {
    plans,
    subscription,
    invoices,
    reload: useCallback(() => {
      reloadSubscription();
      reloadInvoices();
    }, [reloadSubscription, reloadInvoices]),
    refresh: useCallback(() => {
      refreshPlans();
      refreshSubscription();
      refreshInvoices();
    }, [refreshPlans, refreshSubscription, refreshInvoices]),
  };
}

export function useConsent(enabled: boolean): { accepted: Loaded<boolean>; documents: Loaded<LegalDocument[]> } {
  return {
    accepted: useLoaded('/legal/consent', NONE, parseConsent, enabled, 'consent'),
    documents: useLoaded('/legal/documents', NONE, parseDocuments, enabled, 'documents'),
  };
}

export function useFarmContact(enabled: boolean): Loaded<{ phone: string; address: string }> {
  return useLoaded('/settings/farm', NONE, parseFarmProfile, enabled, 'farm');
}
