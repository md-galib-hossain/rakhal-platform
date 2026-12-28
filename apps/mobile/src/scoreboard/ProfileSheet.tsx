/**
 * The profile behind a Rakhal ID (T-20261228-galib-03): a farm or an animal of another farm, with only what its owner
 * agreed to share (ADR-009). A farm leads to its best animals and an animal to its farm; Back returns.
 */
import { ApiError, NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Card } from '../components/display/Card.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { EmptyState, ErrorState } from '../components/feedback/StateMessage.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { AnimatedBar } from '../components/motion/AnimatedBar.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { boardArt as art } from '../theme/mobile-only.ts';
import { radius, spacing, touchTarget } from '../theme/tokens.ts';
import { BadgeArt, Garland, Portrait } from './BoardArt.tsx';
import { districtByName } from './districts.ts';
import {
  BADGE_KEYS,
  type Category,
  metalOf,
  monthLabel,
  parseProfile,
  points,
  profilePath,
  type Profile,
  type ProfileTarget,
} from './scoreboard-model.ts';
import { useBoardText } from './useBoardText.ts';

const TYPE_KEYS: Record<Category, MessageKey> = { COW: 'cattle.category.cow', HEIFER: 'cattle.category.heifer', CALF: 'cattle.category.calf' };

type State = { id: string; phase: 'ready'; data: Profile } | { id: string; phase: 'error' | 'offline' | 'gone' };

export function ProfileSheet({ target, onClose }: { target: ProfileTarget | null; onClose: () => void }) {
  const { client } = useAuth();
  const { t } = useBoardText();
  // Opened from inside the sheet, on top of `target`.
  const [trail, setTrail] = useState<ProfileTarget[]>([]);
  // Keeps the content while the sheet slides out.
  const [last, setLast] = useState(target);
  if (target && target !== last) {
    setLast(target);
    setTrail([]);
  }
  const shown = trail[trail.length - 1] ?? last;
  const path = target && shown ? profilePath(shown) : null;
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return;
    let active = true;
    setState(null);
    client
      .get<unknown>(path)
      .then((res) => {
        if (active) setState({ id: path, phase: 'ready', data: parseProfile(res.data) });
      })
      .catch((error: unknown) => {
        if (!active) return;
        const gone = error instanceof ApiError && error.status === 404;
        setState({ id: path, phase: error instanceof NetworkError ? 'offline' : gone ? 'gone' : 'error' });
      });
    return () => {
      active = false;
    };
  }, [client, path, attempt]);

  const open = useCallback((next: ProfileTarget) => setTrail((now) => [...now, next]), []);
  const current = state && shown && state.id === profilePath(shown) ? state : null;

  return (
    <HealthSheetFrame
      visible={target !== null}
      title={t(shown?.kind === 'animal' ? 'board.profile.animal' : 'board.profile.farm')}
      onClose={onClose}
      testID="profile-sheet"
      noCancel
      actions={
        trail.length > 0
          ? [{ label: t('common.back'), onPress: () => setTrail((now) => now.slice(0, -1)), variant: 'secondary', testID: 'profile-back' }]
          : []
      }
    >
      {current?.phase === 'ready' ? (
        <ProfileBody profile={current.data} onOpen={open} />
      ) : current?.phase === 'gone' ? (
        <EmptyState title={t('board.profile.gone')} description={t('board.profile.goneBody')} testID="profile-gone" />
      ) : current ? (
        <ErrorState kind={current.phase === 'offline' ? 'network' : 'generic'} onRetry={() => setAttempt((n) => n + 1)} testID="profile-error" />
      ) : (
        <SkeletonList rows={4} />
      )}
    </HealthSheetFrame>
  );
}

function ProfileBody({ profile: p, onOpen }: { profile: Profile; onOpen: (target: ProfileTarget) => void }) {
  const { t, locale, digits } = useBoardText();
  const { colors } = useTheme();
  const format = useFormat();
  const n = (value: number) => points(value, format);
  const place = (rank: number, total: number) => t('board.profile.place', { rank: format.numberSafe(rank), total: format.numberSafe(total) });
  const known = districtByName(p.district);
  const district = known ? t(known.labelKey) : p.district;
  const kind = p.category ?? 'FARM';
  const metal = p.rank === null ? null : metalOf(p.rank);
  const past = p.history.filter((s) => s.month !== p.month);
  const { farm } = p;
  return (
    <>
      <View style={{ alignItems: 'center', gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg, backgroundColor: art.stage }}>
        {metal ? <Garland metal={metal} kind={kind} seed={p.publicId} size={112} /> : <Portrait kind={kind} seed={p.publicId} size={84} />}
        <Text role="h2" accessibilityRole="header" style={{ color: art.onStage, textAlign: 'center', width: '100%' }} testID="profile-name">
          {p.name ?? t('board.profile.noName')}
        </Text>
        <Text role="label" style={{ color: art.gold, textAlign: 'center', width: '100%' }} selectable testID="profile-id">
          {`${t('board.id')} ${p.publicId}`}
        </Text>
        <Text role="caption" style={{ color: art.onStage, textAlign: 'center', width: '100%' }}>
          {[p.category ? t(TYPE_KEYS[p.category]) : null, district].filter(Boolean).join(' · ')}
        </Text>
        <Text role="h1" style={{ color: art.gold, textAlign: 'center', width: '100%' }} testID="profile-score">
          {p.score === null ? '—' : t('aqr.partPoints', { points: n(p.score), max: n(100) })}
        </Text>
        <Text role="label" style={{ color: art.onStage, textAlign: 'center', width: '100%' }}>
          {p.rank === null || p.total === null ? t('board.profile.notNow') : `${place(p.rank, p.total)} · ${monthLabel(p.month, locale, digits)}`}
        </Text>
      </View>

      {farm ? (
        <LinkRow
          onPress={() => onOpen({ kind: 'farm', publicId: farm.publicId, title: farm.name })}
          testID="profile-farm"
          art={<Portrait kind="FARM" seed={farm.publicId} size={40} />}
          title={farm.name}
          detail={farm.publicId}
          label={`${farm.name}, ${t('board.id')} ${farm.publicId}`}
        />
      ) : null}

      <Section title={t('board.badges')}>
        {p.badges.length === 0 ? (
          <Text color="mutedForeground">{t('board.profile.noBadges')}</Text>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }} testID="profile-badges">
            {p.badges.map((code) => (
              <View key={code} accessible style={{ width: 92, alignItems: 'center', gap: spacing.xs }}>
                <BadgeArt code={code} earned size={48} />
                <Text role="caption" style={{ textAlign: 'center', width: '100%' }}>
                  {t(BADGE_KEYS[code])}
                </Text>
              </View>
            ))}
          </View>
        )}
      </Section>

      {past.length > 0 ? (
        <Section title={t('board.profile.history')}>
          {past.map((s) => (
            <View key={s.month} accessible style={{ gap: spacing.xs }} testID={`profile-month-${s.month}`}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.sm }}>
                <Text role="label">{monthLabel(s.month, locale, digits)}</Text>
                <Text role="caption">{`${n(s.score)} · ${place(s.rank, s.total)}`}</Text>
              </View>
              <AnimatedBar fraction={s.score / 100} fillColor={colors.primary} trackStyle={{ height: 6, borderRadius: 3, backgroundColor: colors.secondary }} fromZero />
            </View>
          ))}
        </Section>
      ) : null}

      {p.animals.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <Text role="title" accessibilityRole="header">
            {t('board.profile.animals')}
          </Text>
          {p.animals.map((a) => {
            const title = a.name ?? a.publicId;
            const type = a.category ? t(TYPE_KEYS[a.category]) : null;
            return (
              <LinkRow
                key={a.publicId}
                onPress={() => onOpen({ kind: 'animal', publicId: a.publicId, title })}
                testID={`profile-animal-${a.publicId}`}
                art={<Portrait kind={a.category ?? 'COW'} seed={a.publicId} size={40} />}
                title={title}
                detail={[a.name ? a.publicId : null, type].filter(Boolean).join(' · ')}
                score={n(a.score)}
                label={[title, a.name ? `${t('board.id')} ${a.publicId}` : null, type, t('aqr.partPoints', { points: n(a.score), max: n(100) })].filter(Boolean).join(', ')}
              />
            );
          })}
        </View>
      ) : null}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card style={{ gap: spacing.sm }}>
      <Text role="title" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </Card>
  );
}

function LinkRow({
  art: picture,
  title,
  detail,
  score,
  label,
  onPress,
  testID,
}: {
  art: ReactNode;
  title: string;
  detail: string;
  score?: string;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const { t } = useBoardText();
  const { colors } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('board.openProfile')}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={{
        minHeight: touchTarget.primary,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        padding: spacing.sm,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
      }}
    >
      {picture}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text role="label" weight="semibold">
          {title}
        </Text>
        <Text role="caption" color="mutedForeground">
          {detail}
        </Text>
      </View>
      {score ? (
        <Text role="title" weight="semibold" color="primaryText">
          {score}
        </Text>
      ) : null}
      <Glyph name="chevronRight" size={20} color="mutedForeground" />
    </PressableSurface>
  );
}
