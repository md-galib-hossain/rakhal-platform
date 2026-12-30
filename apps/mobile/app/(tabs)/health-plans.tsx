import { Redirect } from 'expo-router';

/** Health plans moved into Healthcare: old links and a stored last tab land on its Plans tab. */
export default function HealthPlansRoute() {
  return <Redirect href={{ pathname: '/health', params: { tab: 'plans' } }} />;
}
