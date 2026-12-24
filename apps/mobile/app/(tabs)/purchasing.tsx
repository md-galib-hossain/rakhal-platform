import { useLocalSearchParams } from 'expo-router';
import { PurchasingScreen } from '../../src/purchasing/PurchasingScreen.tsx';

/** Hidden tab reached from More > Purchasing: inside the tab shell, so the Rakhal header and the bottom bar stay. */
export default function PurchasingRoute() {
  // Finance links here with `?dues=<stamp>`: a new stamp per tap re-applies the unpaid filter.
  const { dues } = useLocalSearchParams<{ dues?: string }>();
  return <PurchasingScreen duesRequest={dues} />;
}
