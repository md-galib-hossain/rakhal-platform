import { router } from 'expo-router';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeftIcon } from '../../src/cattle/CattleIcons.tsx';
import { PressableSurface } from '../../src/components/internal/PressableSurface.tsx';
import { Heading } from '../../src/components/primitives/Text.tsx';
import { FeedScreen } from '../../src/feed/FeedScreen.tsx';
import { useFormat } from '../../src/i18n/useFormat.ts';
import { PermissionGate } from '../../src/permissions/PermissionGate.tsx';
import { useLocale } from '../../src/providers/LocaleProvider.tsx';
import { useTheme } from '../../src/providers/ThemeProvider.tsx';

export default function FeedRoute() {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'bottom']}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: tokens.spacing.sm,
          paddingHorizontal: tokens.spacing.md,
          paddingVertical: tokens.spacing.xs,
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={t('feed.back')}
          pressedStyle="overlay"
          onPress={() => router.back()}
          testID="feed-back-btn"
          style={{
            minWidth: tokens.touchTarget.min,
            minHeight: tokens.touchTarget.min,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: tokens.radius.md,
          }}
        >
          <ArrowLeftIcon size={20} color={colors.foreground} />
        </PressableSurface>
        <Heading role="h2">{t('feed.title')}</Heading>
      </View>
      <PermissionGate permission="feed.read">
        <FeedScreen today={format.farmDay(Date.now())} />
      </PermissionGate>
    </SafeAreaView>
  );
}
