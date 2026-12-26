import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Heading, Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { MoonIcon, SunCloudIcon, SunIcon } from '../milk/MilkCustomIcons.tsx';
import {
  DEFAULT_SESSIONS,
  parseActiveSessions,
  SESSION_LABEL_KEYS,
  type MilkSession,
} from '../milk/milk-model.ts';
import { describePill } from '../offline/describe-row.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { SyncSheet } from '../offline/SyncSheet.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FollowUpsSheet } from '../settings/FollowUpsSheet.tsx';
import { RolesSheet } from '../settings/RolesSheet.tsx';
import type { ThemePref } from '../theme/theme-pref.ts';

const THEME_PREFS: readonly ThemePref[] = ['system', 'light', 'dark'];

/**
 * More / Settings screen (WP6, expanded with detailed sync & offline status).
 * Shows account info, farm switching, sign-out confirmation, and detailed sync status.
 * ADR-007 compliant: no drop shadows, 1px borders and tokens only.
 */
export function MoreScreen() {
  const { colors, tokens, preference, setPreference } = useTheme();
  const { t, locale, setLocale } = useLocale();
  const { user, farmName, permissions, client, signOut } = useAuth();
  const sync = useSync();
  const format = useFormat();
  const stackSyncHeader = shouldStack(useWindowDimensions().fontScale);
  const canManageSessions = can(permissions, 'settings.milk-sessions-manage');
  const canReadSettings = can(permissions, 'settings.read');
  const [farmSheet, setFarmSheet] = useState<'followUps' | 'roles' | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [showSyncSheet, setShowSyncSheet] = useState(false);
  const [savedSessions, setSavedSessions] = useState<MilkSession[]>(() => [...DEFAULT_SESSIONS]);
  const [selectedSessions, setSelectedSessions] = useState<MilkSession[]>(() => [...DEFAULT_SESSIONS]);
  const [savingSessions, setSavingSessions] = useState(false);
  const [sessionsFeedback, setSessionsFeedback] = useState<{ type: 'saved' | 'error'; message: string } | null>(null);
  const userEditedSessions = useRef(false);

  useEffect(() => {
    if (!canManageSessions || !sync.ready) return;
    let cancelled = false;
    void sync.readSessionConfig().then((cfg) => {
      if (cancelled || userEditedSessions.current) return;
      const active = parseActiveSessions(cfg);
      if (active.length > 0) {
        setSavedSessions(active);
        setSelectedSessions(active);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [canManageSessions, sync]);

  useEffect(() => {
    if (!canManageSessions) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await client.get<{ sessionConfig?: unknown }>('/milk/log');
        if (cancelled || userEditedSessions.current) return;
        const active = parseActiveSessions(res.data?.sessionConfig);
        if (active.length > 0) {
          setSavedSessions(active);
          setSelectedSessions(active);
        }
      } catch {
        // Offline or failed fetch: keep cached/default sessions without disrupting settings.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canManageSessions, client]);

  function toggleSession(s: MilkSession) {
    setSessionsFeedback(null);
    setSelectedSessions((prev) => {
      const isCurrentlyActive = prev.includes(s);
      if (isCurrentlyActive) {
        if (prev.length <= 1) {
          setSessionsFeedback({ type: 'error', message: t('milk.sessionMinOne') });
          return prev;
        }
        userEditedSessions.current = true;
        return prev.filter((item) => item !== s);
      }
      userEditedSessions.current = true;
      return DEFAULT_SESSIONS.filter((item) => item === s || prev.includes(item));
    });
  }

  const isSessionsDirty =
    selectedSessions.length !== savedSessions.length ||
    selectedSessions.some((s, idx) => s !== savedSessions[idx]);

  async function handleSaveSessions() {
    setSessionsFeedback(null);
    setSavingSessions(true);
    try {
      await client.patch('/settings/modules/milk-sessions', {
        active_sessions: selectedSessions.map((s) => s.toLowerCase()),
      });
      await sync.writeSessionConfig(selectedSessions);
      userEditedSessions.current = false;
      setSavedSessions(selectedSessions);
      setSessionsFeedback({ type: 'saved', message: t('more.milkSessions.saved') });
    } catch {
      setSessionsFeedback({ type: 'error', message: t('more.milkSessions.saveFailed') });
    } finally {
      setSavingSessions(false);
    }
  }

  function renderSessionIcon(s: MilkSession, active: boolean) {
    const iconColor = !active
      ? colors.mutedForeground
      : s === 'MORNING'
        ? colors.sessionMorning
        : s === 'NOON'
          ? colors.sessionNoon
          : s === 'EVENING'
            ? colors.sessionEvening
            : colors.accentIndigo;
    switch (s) {
      case 'MORNING':
      case 'NOON':
        return <SunIcon size={18} color={iconColor} />;
      case 'EVENING':
        return <SunCloudIcon size={18} color={iconColor} />;
      case 'NIGHT':
        return <MoonIcon size={18} color={iconColor} />;
    }
  }

  // Entries still on the phone (waiting, not sent, or needing review): signing out deletes them (ADR-006 section 8).
  const unsent = sync.snapshot.waiting + sync.snapshot.failed + sync.snapshot.conflict;

  async function finishSignOut() {
    setSigningOut(true);
    try {
      await sync.clearAll();
    } finally {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
    await signOut();
  }

  const onSignOut = () => (unsent > 0 ? setConfirmSignOut(true) : void finishSignOut());

  // Development only: queue one harmless milk entry to try the offline queue by hand.
  async function queueDevEntry() {
    const [cow] = await sync.readCache('cattle', { limit: 1 });
    if (!cow || typeof cow.id !== 'string') return;
    const date = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
    await sync.enqueue({
      endpoint: 'milk.saveLog',
      method: 'POST',
      path: '/milk/log',
      body: { date, session: 'MORNING', entries: [{ cattleId: cow.id, yieldL: 1, baseUpdatedAt: null }] },
    });
  }

  const pill = describePill(sync.snapshot);
  const params = pill.params?.count !== undefined ? { count: format.numberSafe(pill.params.count as number) } : undefined;
  const pillLabel = t(pill.key, params);

  return (
    <ScrollView
      testID="screen-more"
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: tokens.spacing.xl, gap: tokens.spacing.lg }}
    >
      <Heading role="h2">{t('more.account')}</Heading>
      <Text>{user ? user.name : t('home.signedIn')}</Text>
      {farmName ? <Text color="mutedForeground">{farmName}</Text> : null}
      <Button label={t('home.changeFarm')} variant="secondary" onPress={() => router.push('/farm')} />
      <Button label={t('home.signOut')} variant="ghost" size="md" onPress={onSignOut} testID="sign-out" />

      {/* Settings / Language Section */}
      <Card testID="more-language-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Heading role="h2">{t('common.language')}</Heading>
          <View
            style={{
              flexDirection: 'row',
              borderRadius: tokens.radius.full,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              overflow: 'hidden',
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('language.bn')}
              accessibilityState={{ selected: locale === 'bn' }}
              testID="more-language-bn"
              onPress={() => setLocale('bn')}
              style={{
                paddingVertical: tokens.spacing.xs,
                paddingHorizontal: tokens.spacing.md,
                minWidth: 48,
                minHeight: 36,
                borderRadius: tokens.radius.full,
                backgroundColor: locale === 'bn' ? colors.primary : colors.card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                weight="semibold"
                color={locale === 'bn' ? 'primaryForeground' : 'foreground'}
                style={{ fontSize: 13 }}
              >
                বাং
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('language.en')}
              accessibilityState={{ selected: locale === 'en' }}
              testID="more-language-en"
              onPress={() => setLocale('en')}
              style={{
                paddingVertical: tokens.spacing.xs,
                paddingHorizontal: tokens.spacing.md,
                minWidth: 48,
                minHeight: 36,
                borderRadius: tokens.radius.full,
                backgroundColor: locale === 'en' ? colors.primary : colors.card,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text
                weight="semibold"
                color={locale === 'en' ? 'primaryForeground' : 'foreground'}
                style={{ fontSize: 13 }}
              >
                EN
              </Text>
            </Pressable>
          </View>
        </View>
      </Card>

      {/* Theme: stored per device; "system" follows the phone setting. */}
      <Card testID="more-theme-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
        <Heading role="h2">{t('common.theme')}</Heading>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
          {THEME_PREFS.map((value) => {
            const selected = preference === value;
            return (
              <PressableSurface
                key={value}
                accessibilityRole="button"
                accessibilityLabel={t(`theme.${value}`)}
                accessibilityState={{ selected }}
                pressedStyle="overlay"
                onPress={() => setPreference(value)}
                testID={`more-theme-${value}`}
                style={{
                  flexGrow: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: tokens.spacing.xs,
                  minHeight: tokens.touchTarget.min,
                  paddingHorizontal: tokens.spacing.md,
                  borderRadius: tokens.radius.lg,
                  borderWidth: 1,
                  borderColor: selected ? colors.primaryEdge : colors.border,
                  backgroundColor: selected ? colors.primary : colors.card,
                }}
              >
                {selected ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
                <Text role="label" color={selected ? 'primaryForeground' : 'foreground'}>
                  {t(`theme.${value}`)}
                </Text>
              </PressableSurface>
            );
          })}
        </View>
      </Card>

      {/* Milking Sessions Configuration (gated by settings.milk-sessions-manage) */}
      {canManageSessions ? (
        <Card testID="more-milk-sessions-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
          <Heading role="h2">{t('more.milkSessions.title')}</Heading>
          <Text role="caption" color="mutedForeground">
            {t('more.milkSessions.description')}
          </Text>

          <View style={{ gap: tokens.spacing.xs, marginTop: tokens.spacing.xs }}>
            {DEFAULT_SESSIONS.map((s) => {
              const isActive = selectedSessions.includes(s);
              return (
                <PressableSurface
                  key={s}
                  accessibilityRole="checkbox"
                  accessibilityLabel={t(SESSION_LABEL_KEYS[s])}
                  accessibilityState={{ checked: isActive }}
                  pressedStyle="overlay"
                  onPress={() => toggleSession(s)}
                  testID={`more-milk-session-${s.toLowerCase()}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingVertical: tokens.spacing.sm,
                    paddingHorizontal: tokens.spacing.md,
                    borderRadius: tokens.radius.lg,
                    borderWidth: 1,
                    borderColor: isActive ? colors.primaryEdge : colors.border,
                    backgroundColor: isActive ? colors.successTint : colors.card,
                    minHeight: tokens.touchTarget.min,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm }}>
                    {renderSessionIcon(s, isActive)}
                    <Text role="label" color={isActive ? 'foreground' : 'mutedForeground'}>
                      {t(SESSION_LABEL_KEYS[s])}
                    </Text>
                  </View>

                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: tokens.radius.sm,
                      borderWidth: isActive ? 0 : 1.5,
                      borderColor: isActive ? colors.primary : colors.inputBorder,
                      backgroundColor: isActive ? colors.primary : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {isActive ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
                  </View>
                </PressableSurface>
              );
            })}
          </View>

          {sessionsFeedback ? (
            <View
              testID="more-milk-sessions-feedback"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: tokens.spacing.xs,
                padding: tokens.spacing.sm,
                borderRadius: tokens.radius.md,
                backgroundColor:
                  sessionsFeedback.type === 'saved' ? colors.successTint : colors.destructiveTint,
              }}
            >
              <Glyph
                name={sessionsFeedback.type === 'saved' ? 'check' : 'exclamation'}
                size={16}
                color={sessionsFeedback.type === 'saved' ? 'primary' : 'destructive'}
              />
              <Text
                role="caption"
                color={sessionsFeedback.type === 'saved' ? 'foreground' : 'destructiveText'}
                style={{ flexShrink: 1 }}
              >
                {sessionsFeedback.message}
              </Text>
            </View>
          ) : null}

          <View style={{ marginTop: tokens.spacing.xs }}>
            <Button
              label={t('milk.saveSessions')}
              variant="primary"
              size="md"
              disabled={!isSessionsDirty || savingSessions}
              loading={savingSessions}
              onPress={() => void handleSaveSessions()}
              testID="more-milk-sessions-save"
            />
          </View>
        </Card>
      ) : null}

      {canReadSettings ? (
        <>
          <Card testID="more-followups-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
            <Heading role="h2">{t('followUps.title')}</Heading>
            <Text role="body" color="mutedForeground">
              {t('followUps.description')}
            </Text>
            <Button
              label={t('settings.open')}
              accessibilityLabel={t('followUps.title')}
              variant="secondary"
              size="md"
              onPress={() => setFarmSheet('followUps')}
              testID="more-open-followups"
            />
          </Card>
          <Card testID="more-roles-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
            <Heading role="h2">{t('roles.title')}</Heading>
            <Text role="body" color="mutedForeground">
              {t('roles.description')}
            </Text>
            <Button
              label={t('settings.open')}
              accessibilityLabel={t('roles.title')}
              variant="secondary"
              size="md"
              onPress={() => setFarmSheet('roles')}
              testID="more-open-roles"
            />
          </Card>
        </>
      ) : null}
      {farmSheet === 'followUps' ? <FollowUpsSheet onClose={() => setFarmSheet(null)} /> : null}
      {farmSheet === 'roles' ? <RolesSheet onClose={() => setFarmSheet(null)} /> : null}

      {can(permissions, 'activity.read') ? (
        <Card testID="more-activity-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
          <Heading role="h2">{t('activity.title')}</Heading>
          <Text role="body" color="mutedForeground">
            {t('activity.openHint')}
          </Text>
          <Button
            label={t('activity.open')}
            variant="secondary"
            size="md"
            onPress={() => router.push('/activity')}
            testID="more-open-activity"
          />
        </Card>
      ) : null}

      {/* Detailed Sync & Offline Status Section */}
      <Card testID="more-sync-section" padding="lg" style={{ gap: tokens.spacing.sm }}>
        {/* At large text the badge drops under a full-width title; a content-sized Bangla title loses its last word. */}
        <View
          testID="more-sync-header"
          style={
            stackSyncHeader
              ? { flexDirection: 'column', gap: tokens.spacing.sm }
              : {
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: tokens.spacing.sm,
                }
          }
        >
          <Heading role="h2">{t('more.sync')}</Heading>
          <StatusBadge label={pillLabel} tone={pill.tone} testID="more-sync-badge" />
        </View>

        <Text role="body" color="mutedForeground" testID="more-last-updated">
          {sync.snapshot.lastSyncedAt !== null
            ? t('more.lastSynced', { time: format.dateTimeSafe(sync.snapshot.lastSyncedAt) })
            : t('more.neverSynced')}
        </Text>

        {sync.snapshot.waiting > 0 ? (
          <Text role="body" color="warningText" testID="more-pending-count">
            {t('more.pendingCount', { count: format.numberSafe(sync.snapshot.waiting) })}
          </Text>
        ) : null}

        <View style={{ flexDirection: 'row', gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }}>
          <View style={{ flex: 1 }}>
            <Button
              label={t('sync.sheet.syncNow')}
              variant="secondary"
              size="md"
              onPress={() => void sync.syncNow()}
              testID="more-sync-now"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={t('more.viewSyncSheet')}
              variant="secondary"
              size="md"
              onPress={() => setShowSyncSheet(true)}
              testID="more-view-sync-sheet"
            />
          </View>
        </View>
      </Card>

      <SyncSheet visible={showSyncSheet} onClose={() => setShowSyncSheet(false)} />

      <ConfirmSheet
        visible={confirmSignOut}
        title={t('sync.signOut.title')}
        message={t('sync.signOut.message', { count: format.numberSafe(unsent) })}
        confirmLabel={t('sync.signOut.confirm')}
        tone="destructive"
        loading={signingOut}
        onConfirm={() => void finishSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />

      {__DEV__ ? (
        <Button
          label="Queue a test milk entry (dev)"
          variant="secondary"
          size="md"
          onPress={() => void queueDevEntry()}
          testID="dev-queue"
        />
      ) : null}
      {__DEV__ ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push('/dev/gallery')}
          style={{ minHeight: tokens.touchTarget.min, justifyContent: 'center' }}
        >
          <Text color="primary">{t('gallery.title')}</Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}
