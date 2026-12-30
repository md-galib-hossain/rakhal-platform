import { HealthPlansScreen } from '../../src/health/plans/HealthPlansScreen.tsx';

/** Hidden tab reached from More > Health plans: inside the tab shell, so the Rakhal header and the bottom bar stay. */
export default function HealthPlansRoute() {
  return <HealthPlansScreen />;
}
