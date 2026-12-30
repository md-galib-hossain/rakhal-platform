/**
 * Sign-in screen (WP5d): one identifier field (email or username) and a password. Route: `/login`.
 *
 * - Validation before the request: identifier required, password >= 8 (the API's minimum) with inline field errors.
 * - Server failures map to distinct plain messages (wrong credentials / locked, too many tries, no network, server
 *   problem); a session the server ended shows "You were signed out" above the form.
 * - "Continue with Google" (ADR-011) only where the native module and the web client id exist. A cancelled chooser is
 *   silent; other failures use the same single error line as the password form.
 * - Success needs no navigation code: the AuthGate sees `signedIn` and moves to the farm picker or home.
 * - Language chips on the screen itself: a worker may not have the right language yet when first opening the app.
 */
import { useRef, useState } from 'react';
import { View, type TextInputInstance } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardRoom } from '../components/internal/KeyboardRoom.tsx';
import type { Locale } from '@rakhal/domain';
import { EyeIcon } from '../assets/icons/EyeIcon.tsx';
import { EyeOffIcon } from '../assets/icons/EyeOffIcon.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Heading, Text } from '../components/primitives/Text.tsx';
import { authErrorMessageKey, googleAuthErrorMessageKey } from '../auth/auth-errors.ts';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isGoogleSignInAvailable, requestGoogleIdToken } from '../auth/google-native.ts';
import type { MessageKey } from '../i18n/messages.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';

const MIN_PASSWORD_LENGTH = 8;
const LOCALES: readonly Locale[] = ['bn', 'en'];
const GOOGLE_FAILURES = {
  noPlayServices: 'auth.google.error.playServices',
  network: 'auth.error.network',
  failed: 'auth.google.error.failed',
} as const;

export function LoginScreen() {
  const { signIn, signInWithGoogle, expired } = useAuth();
  const { t, locale, setLocale } = useLocale();
  const { tokens, colors } = useTheme();
  const insets = useSafeAreaInsets();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  // A ref, not the state: a second tap can arrive before the re-render.
  const googleRunning = useRef(false);
  // Errors are kept as message KEYS and translated when rendered, so they follow a language switch on the same screen.
  const [identifierError, setIdentifierError] = useState<MessageKey | undefined>();
  const [passwordError, setPasswordError] = useState<MessageKey | undefined>();
  const [formError, setFormError] = useState<MessageKey | undefined>();
  const passwordRef = useRef<TextInputInstance | null>(null);

  async function submit() {
    if (submitting || googleRunning.current) return;
    const trimmed = identifier.trim();
    const idError = trimmed === '' ? 'auth.error.identifierRequired' : undefined;
    const pwError = password.length < MIN_PASSWORD_LENGTH ? 'auth.error.passwordShort' : undefined;
    setIdentifierError(idError);
    setPasswordError(pwError);
    setFormError(undefined);
    if (idError || pwError) return;

    setSubmitting(true);
    try {
      await signIn(trimmed, password);
    } catch (error) {
      setFormError(authErrorMessageKey(error));
      setSubmitting(false);
    }
  }

  async function continueWithGoogle() {
    if (submitting || googleRunning.current) return;
    googleRunning.current = true;
    setGoogleBusy(true);
    setFormError(undefined);
    try {
      const result = await requestGoogleIdToken();
      if (result.type === 'token') await signInWithGoogle(result.idToken);
      else if (result.type !== 'cancelled') setFormError(GOOGLE_FAILURES[result.type]);
    } catch (error) {
      setFormError(googleAuthErrorMessageKey(error));
    } finally {
      googleRunning.current = false;
      setGoogleBusy(false);
    }
  }

  return (
    <KeyboardRoom
      style={{ flex: 1, backgroundColor: colors.background }}
    >
      <KeyboardScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + tokens.spacing.xxl,
          paddingBottom: insets.bottom + tokens.spacing.xxl,
          paddingLeft: insets.left + tokens.spacing.xl,
          paddingRight: insets.right + tokens.spacing.xl,
          gap: tokens.spacing.lg,
        }}
      >
        <ChipGroup accessibilityLabel={t('common.language')}>
          {LOCALES.map((value) => (
            <Chip
              key={value}
              label={t(value === 'bn' ? 'language.bn' : 'language.en')}
              selected={locale === value}
              onPress={() => setLocale(value)}
              testID={`login-language-${value}`}
            />
          ))}
        </ChipGroup>

        <View style={{ gap: tokens.spacing.xs }}>
          <Heading>{t('auth.login.title')}</Heading>
          <Text color="mutedForeground">{t('auth.login.subtitle')}</Text>
        </View>

        {expired ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" testID="login-expired-notice">
            <Text role="label">{t('state.error.session.title')}</Text>
            <Text color="mutedForeground">{t('state.error.session.message')}</Text>
          </View>
        ) : null}

        <TextField
          label={t('auth.field.identifier')}
          value={identifier}
          onChangeText={setIdentifier}
          error={identifierError ? t(identifierError) : undefined}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
          disabled={submitting}
          testID="login-identifier"
        />

        <View style={{ gap: tokens.spacing.xs }}>
          <TextField
            label={t('auth.field.password')}
            value={password}
            onChangeText={setPassword}
            error={passwordError ? t(passwordError) : undefined}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="done"
            onSubmitEditing={() => void submit()}
            inputRef={passwordRef}
            disabled={submitting}
            testID="login-password"
            trailingAction={{
              icon: showPassword ? (
                <EyeOffIcon size={20} color={colors.mutedForeground} />
              ) : (
                <EyeIcon size={20} color={colors.mutedForeground} />
              ),
              onPress: () => setShowPassword((v) => !v),
              accessibilityLabel: t(showPassword ? 'auth.password.hide' : 'auth.password.show'),
              testID: 'login-toggle-password',
            }}
          />
          <View style={{ alignItems: 'flex-end', marginTop: -tokens.spacing.xs }}>
            <Button
              label={t('auth.login.forgotPassword')}
              variant="ghost"
              size="md"
              fullWidth={false}
              onPress={() => router.push('/forgot-password')}
              testID="login-forgot-password"
            />
          </View>
        </View>

        {formError ? (
          <View accessibilityRole="alert" accessibilityLiveRegion="polite" testID="login-form-error">
            <Text color="destructive">{t(formError)}</Text>
          </View>
        ) : null}

        <Button label={t('auth.submit')} onPress={() => void submit()} loading={submitting} disabled={googleBusy} testID="login-submit" />

        {isGoogleSignInAvailable() ? (
          <Button
            label={t('auth.google.continue')}
            variant="secondary"
            size="lg"
            onPress={() => void continueWithGoogle()}
            loading={googleBusy}
            disabled={submitting}
            testID="login-google"
          />
        ) : null}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: tokens.spacing.xs, marginTop: tokens.spacing.xs }}>
          <Text role="caption" color="mutedForeground">
            {t('auth.login.signUpPrompt')}
          </Text>
          <Button
            label={t('auth.login.signUpLink')}
            variant="ghost"
            size="md"
            fullWidth={false}
            onPress={() => router.push('/register')}
            testID="login-go-to-register"
          />
        </View>
      </KeyboardScrollView>
    </KeyboardRoom>
  );
}
