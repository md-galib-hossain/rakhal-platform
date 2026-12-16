import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFormat } from '../../src/i18n/useFormat.ts';
import { FeedScreen } from '../../src/feed/FeedScreen.tsx';
import { AppHeader } from '../../src/navigation/AppHeader.tsx';
import { PermissionGate } from '../../src/permissions/PermissionGate.tsx';
import { useTheme } from '../../src/providers/ThemeProvider.tsx';

/**
 * Stack screen reached from More > Feeding. Same top as Milk / Animal / Home: the shared `AppHeader` (logo, bell), no page
 * title and no divider. There is no on-screen back control (as on the tabs); the Android Back button pops to More.
 * `AppHeader` pads for the status bar itself, so only the bottom edge is a safe area here.
 */
export default function FeedRoute() {
  const { colors } = useTheme();
  const format = useFormat();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.card }} edges={['bottom']}>
      <View style={{ flex: 1 }}>
        <AppHeader />
        <PermissionGate permission="feed.read">
          <FeedScreen today={format.farmDay(Date.now())} />
        </PermissionGate>
      </View>
    </SafeAreaView>
  );
}
