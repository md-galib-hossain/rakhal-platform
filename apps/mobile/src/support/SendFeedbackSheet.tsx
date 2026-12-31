/**
 * Send feedback. The draft lives here and survives a failed send and a closed sheet; only a sent ticket clears it.
 * After sending, the same sheet shows the ticket ID and offers to track it.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader, PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import { pickScreenshot, sendErrorKey, sendFeedback } from './support-api.ts';
import { EMPTY_DRAFT, MESSAGE_MAX, SUPPORT_CATEGORIES, categoryKey, draftErrors, type Draft } from './support-model.ts';

export interface SendFeedbackSheetProps {
  visible: boolean;
  onClose: () => void;
  /** A ticket was created: the list is now out of date. */
  onSent: () => void;
  onTrack: (ticketId: string) => void;
}

export function SendFeedbackSheet({ visible, onClose, onSent, onTrack }: SendFeedbackSheetProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const { colors, tokens } = useTheme();
  const offline = useSync().snapshot.state === 'offline';

  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [sent, setSent] = useState<{ id: string; code: string } | null>(null);
  const sending = useRef(false);

  // The success view stays through the closing animation; the next opening starts a new form.
  useEffect(() => {
    if (!visible) return;
    setSent(null);
    setError(null);
  }, [visible]);

  const errors = tried ? draftErrors(draft) : {};

  const attach = async () => {
    const result = await pickScreenshot();
    if (result.status === 'picked') {
      setDraft((d) => ({ ...d, screenshot: result.uri }));
      setError(null);
    } else if (result.status === 'failed') setError('support.send.pickFailed');
  };

  const send = async () => {
    if (sending.current || offline) return;
    setTried(true);
    if (Object.keys(draftErrors(draft)).length > 0) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const ticket = await sendFeedback(client, draft);
      setDraft(EMPTY_DRAFT);
      setTried(false);
      onSent();
      if (ticket) setSent(ticket);
      else onClose();
    } catch (cause) {
      setError(sendErrorKey(cause));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t(sent ? 'support.sent.title' : 'support.send.title')}
      onClose={onClose}
      busy={busy}
      error={!sent && error ? t(error) : null}
      notice={!sent && offline ? t('support.send.offline') : null}
      noCancel={sent !== null}
      actions={
        sent
          ? [
              { label: t('common.close'), onPress: onClose, variant: 'secondary', testID: 'support-sent-close' },
              { label: t('support.sent.track'), onPress: () => onTrack(sent.id), testID: 'support-track' },
            ]
          : [{ label: t('support.send.submit'), onPress: () => void send(), loading: busy, disabled: offline, testID: 'support-submit' }]
      }
      testID="support-send-sheet"
    >
      {sent ? (
        <View style={{ gap: tokens.spacing.sm, alignItems: 'center', paddingVertical: tokens.spacing.md }} accessibilityLiveRegion="polite">
          <Text role="label" color="mutedForeground">
            {t('support.ticketId')}
          </Text>
          <Text role="h2" color="popoverForeground" testID="support-sent-code">
            {sent.code}
          </Text>
          <Text role="body" color="popoverForeground" style={{ textAlign: 'center', alignSelf: 'stretch' }}>
            {t('support.sent.message')}
          </Text>
        </View>
      ) : (
        <>
          <View style={{ gap: tokens.spacing.xs }}>
            <FieldHeader label={t('support.send.category')} required />
            <ChipGroup accessibilityLabel={t('support.send.category')}>
              {SUPPORT_CATEGORIES.map((category) => (
                <Chip
                  key={category}
                  label={t(categoryKey(category))}
                  selected={draft.category === category}
                  onPress={() => setDraft((d) => ({ ...d, category }))}
                  testID={`support-category-${category}`}
                />
              ))}
            </ChipGroup>
            {errors.category ? (
              <Text role="label" color="destructiveText" accessibilityLiveRegion="polite" testID="support-category-error">
                {t(errors.category)}
              </Text>
            ) : null}
          </View>
          <TextField
            label={t('support.send.message')}
            value={draft.message}
            onChangeText={(message) => setDraft((d) => ({ ...d, message }))}
            placeholder={t('support.send.placeholder')}
            error={errors.message ? t(errors.message) : undefined}
            multiline
            maxLength={MESSAGE_MAX}
            testID="support-message"
          />
          <View style={{ gap: tokens.spacing.xs }}>
            <FieldHeader label={t('support.screenshot')} />
            {draft.screenshot ? (
              <>
                <Image
                  source={{ uri: draft.screenshot }}
                  contentFit="contain"
                  accessibilityLabel={t('support.screenshot')}
                  testID="support-screenshot-preview"
                  style={{ height: 160, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border }}
                />
                <Button
                  label={t('support.send.removeScreenshot')}
                  variant="ghost"
                  size="md"
                  onPress={() => setDraft((d) => ({ ...d, screenshot: null }))}
                  testID="support-screenshot-remove"
                />
              </>
            ) : (
              <Button
                label={t('support.send.addScreenshot')}
                variant="secondary"
                size="md"
                onPress={() => void attach()}
                testID="support-screenshot-add"
              />
            )}
          </View>
        </>
      )}
    </PurchasingSheetFrame>
  );
}
