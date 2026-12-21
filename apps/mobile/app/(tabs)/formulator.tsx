import { FormulatorScreen } from '../../src/formulator/FormulatorScreen.tsx';
import { PermissionGate } from '../../src/permissions/PermissionGate.tsx';

/**
 * Hidden tab reached from More > Feed Formulator (T-20261221-galib-01): inside the tab shell, so the Rakhal header and the
 * bottom bar stay. Gated by `feed.read`; creating, finalizing and deleting recipes are gated again inside the screen.
 */
export default function FormulatorRoute() {
  return (
    <PermissionGate permission="feed.read">
      <FormulatorScreen />
    </PermissionGate>
  );
}
