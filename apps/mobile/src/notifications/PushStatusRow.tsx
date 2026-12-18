import { memo } from 'react';
import { View } from 'react-native';
import { Button } from '../components/actions/Button.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { usePush } from './PushProvider.tsx';
import { actionFor, statusKey } from './push-model.ts';

/**
 * Push status in Notification settings (WP12b): says whether this phone gets alerts with the app closed and, when it
 * does not, why (blocked, offline, Expo Go, ...) with the one button that can fix it. Text is the signal, not colour.
 */
export const PushStatusRow = memo(function PushStatusRow({ testID = 'push-status-row' }: { testID?: string }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const { state, enable, retry } = usePush();
  const action = actionFor(state);
  const status = t(statusKey(state));

  return (
    <View style={{ gap: tokens.spacing.sm }} testID={testID}>
      <Text role="title" color="foreground" style={{ fontWeight: '700', fontSize: 16 }}>
        {t('push.title')}
      </Text>
      <View
        style={{
          gap: tokens.spacing.sm,
          backgroundColor: colors.card,
          borderRadius: tokens.radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          padding: tokens.spacing.md,
        }}
      >
        <Text
          role="body"
          color="foreground"
          testID={`${testID}-status`}
          accessibilityLabel={t('push.a11y.status', { status })}
        >
          {status}
        </Text>
        {action !== null ? (
          <Button
            testID={`${testID}-action`}
            label={
              action === 'retry'
                ? t('push.action.retry')
                : action === 'enable'
                  ? t('push.action.enable')
                  : t('push.action.openSettings')
            }
            variant={action === 'retry' ? 'secondary' : 'primary'}
            size="lg"
            onPress={action === 'retry' ? retry : enable}
          />
        ) : null}
      </View>
    </View>
  );
});
