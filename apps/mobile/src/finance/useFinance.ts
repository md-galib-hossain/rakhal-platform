/**
 * Finance data hooks (T-20261224-galib-03). Lists and single reads reuse the Sales hooks (sequence guard, cursor append,
 * last good value kept). Online only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useLoaded, usePagedList, type Loaded, type LoadStatus, type PagedList } from '../sales/useSales.ts';
import {
  parseAccount,
  parseAging,
  parseBalances,
  parseCashFlow,
  parseProfitLoss,
  parseSummary,
  parseTransaction,
  periodRange,
  transactionQuery,
  type Account,
  type Aging,
  type Balances,
  type CashFlow,
  type FinancePeriod,
  type FinanceSummary,
  type ProfitLoss,
  type TransactionFilters,
  type TransactionRow,
} from './finance-model.ts';

export type { Loaded, LoadStatus, PagedList };

export function useTransactions(filters: TransactionFilters, enabled: boolean): PagedList<TransactionRow> {
  return usePagedList('/finance/transactions', parseTransaction, transactionQuery, '', filters, enabled);
}

const RECENT_QUERY = { limit: 5, sortOrder: 'desc' };
const parseRecent = (raw: unknown): TransactionRow[] | null =>
  Array.isArray(raw) ? raw.map(parseTransaction).filter((r): r is TransactionRow => r !== null) : null;

export function useRecentTransactions(enabled: boolean): Loaded<TransactionRow[]> {
  return useLoaded('/finance/transactions', RECENT_QUERY, parseRecent, enabled, 'recent');
}

/**
 * A period read. `current` says whether `data` belongs to the period asked for: after a period change the last figures
 * are still there while the new ones load, and they must not stay under the new label if that load fails.
 */
function usePeriodRead<T extends { from: string }>(path: string, parse: (raw: unknown) => T | null, period: FinancePeriod, enabled: boolean): Loaded<T> & { current: boolean } {
  const range = periodRange(period, new Date());
  const loaded = useLoaded(path, { from: range.from, to: range.to }, parse, enabled, `${range.from}|${range.to}`);
  return { ...loaded, current: loaded.data !== null && loaded.data.from === range.from };
}

export function useFinanceSummary(period: FinancePeriod, enabled: boolean): Loaded<FinanceSummary> & { current: boolean } {
  return usePeriodRead('/finance/summary', parseSummary, period, enabled);
}

export function useProfitLoss(period: FinancePeriod, enabled: boolean): Loaded<ProfitLoss> & { current: boolean } {
  return usePeriodRead('/finance/reports/profit-loss', parseProfitLoss, period, enabled);
}

export function useCashFlow(period: FinancePeriod, enabled: boolean): Loaded<CashFlow> & { current: boolean } {
  return usePeriodRead('/finance/reports/cash-flow', parseCashFlow, period, enabled);
}

const NO_QUERY = {};

export function useReceivableAging(enabled: boolean): Loaded<Aging> {
  return useLoaded('/finance/receivables/aging', NO_QUERY, parseAging, enabled, 'receivable-aging');
}

export function usePayableAging(enabled: boolean): Loaded<Aging> {
  return useLoaded('/purchasing/payables/aging', NO_QUERY, parseAging, enabled, 'payable-aging');
}

export interface Wallet {
  status: LoadStatus;
  account: Account | null;
  balances: Balances | null;
  refreshing: boolean;
  reload: () => void;
  refresh: () => void;
}

/**
 * The farm's one account and its balance. `GET /finance/accounts/farm-account` CREATES the wallet on a farm that has
 * none, so it is called first (the balance then includes it) and only when the Wallet tab is open.
 */
export function useWallet(enabled: boolean): Wallet {
  const { client } = useAuth();
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [data, setData] = useState<{ account: Account; balances: Balances } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);
  const hasData = useRef(false);
  hasData.current = data !== null;

  const load = useCallback(async () => {
    const run = (seq.current += 1);
    try {
      const account = parseAccount((await client.get<unknown>('/finance/accounts/farm-account')).data);
      const balances = parseBalances((await client.get<unknown>('/finance/balance')).data);
      if (run !== seq.current) return;
      if (!account || !balances) throw new Error('bad payload');
      setData({ account, balances });
      setStatus('ready');
    } catch {
      if (run !== seq.current) return;
      setStatus(hasData.current ? 'ready' : 'error');
    } finally {
      if (run === seq.current) setRefreshing(false);
    }
  }, [client]);

  useEffect(() => {
    if (!enabled) return;
    if (!hasData.current) setStatus('loading');
    void load();
  }, [load, attempt, enabled]);

  return {
    status,
    account: data?.account ?? null,
    balances: data?.balances ?? null,
    refreshing,
    reload: useCallback(() => setAttempt((n) => n + 1), []),
    refresh: useCallback(() => {
      setRefreshing(true);
      void load();
    }, [load]),
  };
}
