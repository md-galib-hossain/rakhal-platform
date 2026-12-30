/**
 * One animal's badge profile: what she earned (with a show or hide switch), and what she can still earn. The switch is
 * online only (ADR-006): sent now or reported, never queued.
 */
import { NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Switch, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { BadgeArt } from '../scoreboard/BoardArt.tsx';
import { BADGE_AGAIN_KEYS, BADGE_HOW_KEYS, BADGE_KEYS } from '../scoreboard/scoreboard-model.ts';
import { useBoardText } from '../scoreboard/useBoardText.ts';
import { radius, spacing } from '../theme/tokens.ts';
import { ANIMAL_BADGE_CODES, parseCattleBadges, type AnimalBadgeCode, type EarnedBadge } from './badge-model.ts';

type State = { phase: 'loading' } | { phase: 'ready'; badges: EarnedBadge[] } | { phase: 'error'; offline: boolean };

export interface AnimalBadgeSheetProps {
  visible: boolean;
  animal: { id: string; name: string };
  onClose: () => void;
  /** A choice was saved: the screens behind show it. */
  onChanged: () => void;
}

export function AnimalBadgeSheet({ visible, animal, onClose, onChanged }: AnimalBadgeSheetProps) {
  const { client, permissions } = useAuth();
  const offline = useSync().snapshot.state === 'offline';
  const { t } = useBoardText();
  const { colors } = useTheme();
  const format = useFormat();
  const canChoose = can(permissions, 'cattle.update');
  const [state, setState] = useState<State>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const path = `/cattle/${encodeURIComponent(animal.id)}/badges`;

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    setState({ phase: 'loading' });
    setFailed(false);
    client
      .get<unknown>(path)
      .then((res) => {
        if (active) setState({ phase: 'ready', badges: parseCattleBadges(res.data) });
      })
      .catch((error: unknown) => {
        if (active) setState({ phase: 'error', offline: error instanceof NetworkError });
      });
    return () => {
      active = false;
    };
  }, [client, path, visible, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const choose = async (badges: EarnedBadge[], code: AnimalBadgeCode, shown: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    const next = badges.map((b) => (b.code === code ? { ...b, shown } : b));
    setState({ phase: 'ready', badges: next });
    try {
      await client.put(path, { hiddenCodes: next.filter((b) => !b.shown).map((b) => b.code) });
      onChanged();
    } catch {
      setState({ phase: 'ready', badges });
      setFailed(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const earned = state.phase === 'ready' ? state.badges : [];
  const locked = ANIMAL_BADGE_CODES.filter((code) => !earned.some((b) => b.code === code));

  return (
    <HealthSheetFrame
      visible={visible}
      title={t('board.badges')}
      subtitle={animal.name}
      onClose={onClose}
      error={failed ? t('cattle.badges.saveFailed') : null}
      notice={canChoose && offline ? t('cattle.badges.offline') : null}
      testID="animal-badge-sheet"
    >
      {state.phase === 'loading' ? (
        <SkeletonList rows={4} />
      ) : state.phase === 'error' ? (
        <ErrorState kind={state.offline ? 'network' : 'generic'} onRetry={retry} testID="animal-badge-error" />
      ) : (
        <>
          {earned.map((badge) => (
            <Row key={badge.code} code={badge.code} earned>
              <Text role="caption" color="mutedForeground">
                {[
                  badge.earnedAt ? t('cattle.badges.earnedOn', { date: format.dateSafe(Date.parse(badge.earnedAt)) }) : null,
                  badge.times > 1 ? t('board.times', { count: format.numberSafe(badge.times) }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, gap: spacing.sm }}>
                <Text role="label" style={{ flex: 1 }}>
                  {badge.shown ? t('cattle.badges.shown') : t('cattle.badges.hidden')}
                </Text>
                {canChoose ? (
                  <Switch
                    testID={`animal-badge-switch-${badge.code}`}
                    accessibilityLabel={t('cattle.badges.show', { name: t(BADGE_KEYS[badge.code]) })}
                    value={badge.shown}
                    disabled={busy || offline}
                    onValueChange={(value) => void choose(earned, badge.code, value)}
                    trackColor={{ false: colors.inputBorder, true: colors.primary }}
                    thumbColor={colors.card}
                    style={{ minWidth: 48, minHeight: 48 }}
                  />
                ) : null}
              </View>
            </Row>
          ))}
          {locked.map((code) => (
            <Row key={code} code={code} earned={false}>
              <Text role="caption" weight="semibold">
                {t('board.notYet')}
              </Text>
            </Row>
          ))}
        </>
      )}
    </HealthSheetFrame>
  );
}

function Row({ code, earned, children }: { code: AnimalBadgeCode; earned: boolean; children: React.ReactNode }) {
  const { t } = useBoardText();
  const { colors } = useTheme();
  return (
    <View
      testID={`animal-badge-${code}-${earned ? 'earned' : 'locked'}`}
      style={{
        flexDirection: 'row',
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: earned ? colors.card : colors.muted,
      }}
    >
      <BadgeArt code={code} earned={earned} size={48} />
      <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
        <Text role="label" weight="semibold">
          {t(BADGE_KEYS[code])}
        </Text>
        <Text role="caption" color="mutedForeground">
          {t(BADGE_HOW_KEYS[code])}
        </Text>
        <Text role="caption" color="mutedForeground">
          {t(BADGE_AGAIN_KEYS[code])}
        </Text>
        {children}
      </View>
    </View>
  );
}
