import { CattleDetailScreen } from '../../src/cattle/CattleDetailScreen.tsx';
import { KeyboardRoom } from '../../src/components/internal/KeyboardRoom.tsx';

export default function CattleDetailRoute() {
  return (
    <KeyboardRoom>
      <CattleDetailScreen />
    </KeyboardRoom>
  );
}
