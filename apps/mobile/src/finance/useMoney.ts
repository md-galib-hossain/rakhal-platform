import { useCallback } from 'react';
import { useFormat } from '../i18n/useFormat.ts';
import { signedMoney } from './finance-model.ts';

/** Money on the Finance screen: a negative amount reads "-৳222" (the shared formatter puts the sign after the taka). */
export function useMoney(): (amount: number) => string {
  const format = useFormat();
  return useCallback((amount: number) => signedMoney(amount, format.moneySafe), [format]);
}
