import { useCallback } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { HealthScreen } from '../../src/health/HealthScreen.tsx';

/** Hidden tab reached from More > Healthcare: inside the tab shell, so the Rakhal header and the bottom bar stay. */
export default function HealthRoute() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const taken = useCallback(() => router.setParams({ tab: undefined }), []);
  return <HealthScreen requestedTab={tab === 'work' || tab === 'plans' ? tab : undefined} onTabTaken={taken} />;
}
