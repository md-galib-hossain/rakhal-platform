import { useLocalSearchParams } from 'expo-router';
import { SalesScreen } from '../../src/sales/SalesScreen.tsx';

/** Hidden tab reached from More > Sales: inside the tab shell, so the Rakhal header and the bottom bar stay. */
export default function SalesRoute() {
  // Finance links here with `?dues=<stamp>`: a new stamp per tap re-applies the unpaid filter.
  const { dues } = useLocalSearchParams<{ dues?: string }>();
  return <SalesScreen duesRequest={dues} />;
}
