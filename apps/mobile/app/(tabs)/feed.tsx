import { FeedScreen } from '../../src/feed/FeedScreen.tsx';
import { useFormat } from '../../src/i18n/useFormat.ts';
import { PermissionGate } from '../../src/permissions/PermissionGate.tsx';

/**
 * Hidden tab reached from More > Feeding. Like Inventory and Settings it lives inside the tab shell, so it gets the same
 * Rakhal `AppHeader` and the bottom bar (More stays highlighted) as Milk / Animal / Home: no page title, no divider.
 */
export default function FeedRoute() {
  const format = useFormat();
  return (
    <PermissionGate permission="feed.read">
      <FeedScreen today={format.farmDay(Date.now())} />
    </PermissionGate>
  );
}
