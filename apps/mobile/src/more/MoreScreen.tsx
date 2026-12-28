import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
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
import { ActionRow, Divider, Segmented, SettingsGroup, SettingsRow, ToggleTile } from '../settings/SettingsGroup.tsx';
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
  const canManageSessions = can(permissions, 'settings.milk-sessions-manage');
  const canReadSettings = can(permissions, 'settings.read');
  const stackActions = shouldStack(useWindowDimensions().fontScale);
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

  const userName = user ? user.name : t('home.signedIn');
  const initial = (user?.name ?? farmName ?? '').trim().charAt(0).toUpperCase();
  const lastSynced =
    sync.snapshot.lastSyncedAt !== null
      ? t('more.lastSynced', { time: format.dateTimeSafe(sync.snapshot.lastSyncedAt) })
      : t('more.neverSynced');
  const pending =
    sync.snapshot.waiting > 0 ? t('more.pendingCount', { count: format.numberSafe(sync.snapshot.waiting) }) : null;

  function cancelSessions() {
    userEditedSessions.current = false;
    setSelectedSessions(savedSessions);
    setSessionsFeedback(null);
  }

  return (
    <ScrollView
      testID="screen-more"
      style={{ flex: 1, backgroundColor: colors.card }}
      contentContainerStyle={{ padding: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.xl, gap: tokens.spacing.md }}
    >
      <Text role="title" accessibilityRole="header" style={{ fontWeight: '700' }}>
        {t('nav.settings')}
      </Text>

      <SettingsGroup>
        <PressableSurface
          testID="more-change-farm"
          accessibilityRole="button"
          accessibilityLabel={[t('home.changeFarm'), userName, farmName].filter(Boolean).join(', ')}
          pressedStyle="overlay"
          focusInset
          onPress={() => router.push('/farm')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm, padding: tokens.spacing.md, minHeight: 72, backgroundColor: colors.card }}
        >
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ width: 48, height: 48, borderRadius: tokens.radius.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text role="title" color="primaryForeground">
              {initial}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text role="title">{userName}</Text>
            {farmName ? (
              <Text role="caption" color="mutedForeground">
                {farmName}
              </Text>
            ) : null}
            <Text role="caption" color="primary">
              {t('home.changeFarm')}
            </Text>
          </View>
          <Glyph name="chevronRight" size={20} color="mutedForeground" />
        </PressableSurface>
      </SettingsGroup>

      <SettingsGroup title={t('more.preferences')}>
        <SettingsRow
          testID="more-language-section"
          icon="language"
          title={t('common.language')}
          trailing={
            <Segmented
              value={locale}
              onChange={setLocale}
              segments={[
                { value: 'bn', label: 'বাংলা', accessibilityLabel: t('language.bn'), testID: 'more-language-bn' },
                { value: 'en', label: 'English', accessibilityLabel: t('language.en'), testID: 'more-language-en' },
              ]}
            />
          }
        />
        <Divider />
        {/* Theme is stored per device; "system" follows the phone setting. */}
        <SettingsRow
          testID="more-theme-section"
          icon="theme"
          title={t('common.theme')}
          trailing={
            <Segmented
              value={preference}
              onChange={setPreference}
              segments={THEME_PREFS.map((value) => ({ value, label: t(`theme.${value}`), testID: `more-theme-${value}` }))}
            />
          }
        />
      </SettingsGroup>

      {canManageSessions || canReadSettings ? (
        <SettingsGroup title={t('more.farmSettings')}>
          {/* Milking sessions (settings.milk-sessions-manage). Farm-wide, so it is saved on purpose, not on tap. */}
          {canManageSessions ? (
            <View testID="more-milk-sessions-section" style={{ paddingBottom: tokens.spacing.sm }}>
              <SettingsRow icon="sessions" title={t('more.milkSessions.title')} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs, paddingHorizontal: tokens.spacing.md }}>
                {DEFAULT_SESSIONS.map((s) => (
                  <ToggleTile
                    key={s}
                    label={t(SESSION_LABEL_KEYS[s])}
                    checked={selectedSessions.includes(s)}
                    icon={renderSessionIcon(s, selectedSessions.includes(s))}
                    onPress={() => toggleSession(s)}
                    testID={`more-milk-session-${s.toLowerCase()}`}
                  />
                ))}
              </View>
              {sessionsFeedback ? (
                <View
                  testID="more-milk-sessions-feedback"
                  accessibilityLiveRegion="polite"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: tokens.spacing.xs,
                    padding: tokens.spacing.sm,
                    marginTop: tokens.spacing.sm,
                    marginHorizontal: tokens.spacing.md,
                    borderRadius: tokens.radius.md,
                    backgroundColor: sessionsFeedback.type === 'saved' ? colors.successTint : colors.destructiveTint,
                  }}
                >
                  <Glyph
                    name={sessionsFeedback.type === 'saved' ? 'check' : 'exclamation'}
                    size={16}
                    color={sessionsFeedback.type === 'saved' ? 'primary' : 'destructive'}
                  />
                  <Text role="caption" color={sessionsFeedback.type === 'saved' ? 'foreground' : 'destructiveText'} style={{ flexShrink: 1 }}>
                    {sessionsFeedback.message}
                  </Text>
                </View>
              ) : null}
              {isSessionsDirty ? (
                <View style={{ paddingHorizontal: tokens.spacing.md, marginTop: tokens.spacing.sm }}>
                  {/* Equal halves; one above the other at large text, Save on top. */}
                  <View style={{ flexDirection: stackActions ? 'column-reverse' : 'row', gap: tokens.spacing.sm }}>
                    <View style={stackActions ? undefined : { flex: 1 }}>
                      <Button label={t('common.cancel')} variant="secondary" size="md" disabled={savingSessions} onPress={cancelSessions} testID="more-milk-sessions-cancel" />
                    </View>
                    <View style={stackActions ? undefined : { flex: 1 }}>
                      <Button label={t('milk.saveSessions')} variant="primary" size="md" loading={savingSessions} onPress={() => void handleSaveSessions()} testID="more-milk-sessions-save" />
                    </View>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
          {canReadSettings ? (
            <>
              {canManageSessions ? <Divider /> : null}
              <View testID="more-followups-section">
                <SettingsRow icon="bell" title={t('followUps.title')} onPress={() => setFarmSheet('followUps')} testID="more-open-followups" />
              </View>
              <Divider />
              <View testID="more-roles-section">
                <SettingsRow icon="shield" title={t('roles.title')} onPress={() => setFarmSheet('roles')} testID="more-open-roles" />
              </View>
            </>
          ) : null}
        </SettingsGroup>
      ) : null}
      {farmSheet === 'followUps' ? <FollowUpsSheet onClose={() => setFarmSheet(null)} /> : null}
      {farmSheet === 'roles' ? <RolesSheet onClose={() => setFarmSheet(null)} /> : null}

      <SettingsGroup title={t('more.data')} testID="more-sync-section">
        <SettingsRow
          testID="more-view-sync-sheet"
          icon="sync"
          title={t('more.sync')}
          accessibilityLabel={[t('more.sync'), pillLabel, lastSynced, pending].filter(Boolean).join(', ')}
          onPress={() => setShowSyncSheet(true)}
          subtitle={
            <>
              <Text role="caption" color="mutedForeground" testID="more-last-updated">
                {lastSynced}
              </Text>
              {pending ? (
                <Text role="caption" color="warningText" testID="more-pending-count">
                  {pending}
                </Text>
              ) : null}
            </>
          }
          trailing={<StatusBadge label={pillLabel} tone={pill.tone} singleLine testID="more-sync-badge" />}
        />
        <Divider />
        <ActionRow title={t('sync.sheet.syncNow')} tone="primary" onPress={() => void sync.syncNow()} testID="more-sync-now" />
      </SettingsGroup>

      <SettingsGroup>
        <ActionRow title={t('home.signOut')} tone="destructive" onPress={onSignOut} testID="sign-out" />
      </SettingsGroup>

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
        <SettingsGroup title="Developer">
          <ActionRow title="Queue a test milk entry (dev)" tone="primary" onPress={() => void queueDevEntry()} testID="dev-queue" />
          <Divider />
          <PressableSurface
            accessibilityRole="link"
            pressedStyle="overlay"
            focusInset
            onPress={() => router.push('/dev/gallery')}
            style={{ minHeight: tokens.touchTarget.min, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card }}
          >
            <Text color="primary">{t('gallery.title')}</Text>
          </PressableSurface>
        </SettingsGroup>
      ) : null}
    </ScrollView>
  );
}
