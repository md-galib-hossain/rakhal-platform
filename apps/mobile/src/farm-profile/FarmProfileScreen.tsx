/**
 * The farm's own profile: cover, logo, name, place, then the score and badges the Scoreboard already keeps. Nothing
 * here is shown to other farms. Editing is online only and for the owner.
 */
import { NetworkError } from '@rakhal/api-client';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { photoErrorKey } from '../cattle/animal-photo.ts';
import { PhotoSourceSheet } from '../cattle/PhotoSourceSheet.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { ListRow } from '../components/display/ListRow.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { useLoaded } from '../sales/useSales.ts';
import { BadgeSheet } from '../scoreboard/BadgeSheet.tsx';
import { districtByName } from '../scoreboard/districts.ts';
import { FarmScoreSheet } from '../scoreboard/FarmScoreSheet.tsx';
import { parseBadges, parseSummary, points } from '../scoreboard/scoreboard-model.ts';
import { radius, spacing } from '../theme/tokens.ts';
import { CameraButton } from './CameraButton.tsx';
import { EditFarmSheet } from './EditFarmSheet.tsx';
import { type FarmImageKind, IMAGE_ASPECT, parseFarm } from './farm-profile-model.ts';

const NONE = {};
const LOGO = 72;

export function FarmProfileScreen() {
  return (
    <PermissionGate permission="settings.read">
      <FarmProfileContent />
    </PermissionGate>
  );
}

function FarmProfileContent() {
  const { client, permissions } = useAuth();
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const toast = useToast();
  const board = can(permissions, 'scoreboard.read');
  const farm = useLoaded('/settings/farm', NONE, parseFarm, true, 'farm');
  const summary = useLoaded('/scoreboard/summary', NONE, parseSummary, board, 'summary');
  const badges = useLoaded('/scoreboard/badges', NONE, parseBadges, board, 'badges');

  const [picking, setPicking] = useState<FarmImageKind | null>(null);
  const [busy, setBusy] = useState<FarmImageKind | null>(null);
  const [editing, setEditing] = useState(false);
  const [scoreOpen, setScoreOpen] = useState(false);
  const [badgesOpen, setBadgesOpen] = useState(false);

  // One retry reloads everything on the page.
  const reload = () => {
    farm.reload();
    summary.reload();
    badges.reload();
  };
  const refresh = () => {
    farm.refresh();
    summary.refresh();
    badges.refresh();
  };

  async function change(kind: FarmImageKind, uri: string | null) {
    setBusy(kind);
    try {
      if (uri) {
        const form = new FormData();
        // Expo's fetch reads a `File`; it rejects React Native's old `{ uri, name, type }` part.
        form.append('file', new File(uri) as unknown as Blob);
        await client.post(`/settings/farm/${kind}`, form);
      } else {
        await client.delete(`/settings/farm/${kind}`);
      }
      toast.show({ message: t(uri ? 'cattle.photo.saved' : 'cattle.photo.removed'), tone: 'success', bottomOffset: 90 });
      farm.refresh();
    } catch (error) {
      const fallback = uri ? 'cattle.photo.uploadFailed' : 'cattle.photo.removeFailed';
      toast.show({ message: t(error instanceof NetworkError ? 'farm.profile.offline' : photoErrorKey(error, fallback)), tone: 'error', bottomOffset: 90 });
    } finally {
      setBusy(null);
    }
  }

  if (farm.status === 'loading') return <View style={{ flex: 1, backgroundColor: colors.card, padding: spacing.lg }}><SkeletonList rows={4} /></View>;
  if (farm.status === 'error' || !farm.data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.card }}>
        <ErrorState onRetry={reload} testID="farm-profile-error" />
      </View>
    );
  }

  const data = farm.data;
  const district = districtByName(data.district);
  // A generated ID is joined as it is: Bangla digits could not be typed back.
  const place = [data.upazila, district ? t(district.labelKey) : data.district].filter(Boolean).join(', ');
  const score = summary.data?.score ?? null;
  const imageUrl = picking === 'logo' ? data.logoUrl : data.coverUrl;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }}>
      <ScrollView
        testID="farm-profile"
        contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg }}
        refreshControl={<RefreshControl refreshing={farm.refreshing} onRefresh={refresh} />}
      >
        <View style={{ aspectRatio: 3, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.successTint, overflow: 'hidden' }}>
          {data.coverUrl ? (
            <Image source={{ uri: data.coverUrl }} style={{ flex: 1 }} contentFit="cover" accessibilityLabel={t('farm.profile.cover')} testID="farm-cover" />
          ) : null}
          {data.canEdit ? (
            <CameraButton accessibilityLabel={t('farm.profile.changeCover')} loading={busy === 'cover'} disabled={busy !== null} onPress={() => setPicking('cover')} style={{ top: spacing.xs, right: spacing.xs }} testID="farm-change-cover" />
          ) : null}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md }}>
          {/* Wider than the picture, so the corner button stays inside its parent and Android can touch it. */}
          <View style={{ width: LOGO + spacing.sm, height: LOGO + spacing.sm }}>
            <View style={{ width: LOGO, height: LOGO, borderRadius: LOGO / 2, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.successTint, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              {data.logoUrl ? (
                <Image source={{ uri: data.logoUrl }} style={{ width: LOGO, height: LOGO }} contentFit="cover" accessibilityLabel={t('farm.profile.logo')} testID="farm-logo" />
              ) : (
                <Text role="title" accessible={false}>
                  {Array.from(data.name)[0]}
                </Text>
              )}
            </View>
            {data.canEdit ? (
              <CameraButton accessibilityLabel={t('farm.profile.changeLogo')} loading={busy === 'logo'} disabled={busy !== null} onPress={() => setPicking('logo')} style={{ right: 0, bottom: 0 }} testID="farm-change-logo" />
            ) : null}
          </View>
          <View style={{ flex: 1, minWidth: 160, gap: spacing.xs }}>
            <Text role="title" accessibilityRole="header">
              {data.name}
            </Text>
            <Text role="caption" color="mutedForeground" testID="farm-identity">
              {[data.publicId, place].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </View>

        {data.description ? <Text>{data.description}</Text> : null}
        {data.canEdit ? <Button label={t('farm.profile.editDetails')} variant="secondary" fullWidth={false} onPress={() => setEditing(true)} testID="farm-edit" /> : null}

        {!board ? null : summary.status === 'error' ? (
          <ErrorState onRetry={reload} testID="farm-profile-board-error" />
        ) : summary.data ? (
          <Card padding="none" style={{ overflow: 'hidden' }}>
            <ListRow
              title={t('board.farmScore')}
              subtitle={score === null ? t('farm.profile.noScore', { days: format.numberSafe(summary.data.minLoggedDays) }) : points(score, format)}
              onPress={() => setScoreOpen(true)}
              divider
              testID="farm-score"
            />
            <ListRow
              title={t('board.badges')}
              subtitle={t('farm.profile.badgeCount', { count: format.numberSafe(badges.data?.length ?? 0) })}
              onPress={() => setBadgesOpen(true)}
              divider
              testID="farm-badges"
            />
            <ListRow title={t('board.streak')} subtitle={t('board.streakDays', { count: format.numberSafe(summary.data.streakDays) })} showChevron={false} testID="farm-streak" />
          </Card>
        ) : null}
      </ScrollView>

      <PhotoSourceSheet
        visible={picking !== null}
        title={t(picking === 'logo' ? 'farm.profile.logo' : 'farm.profile.cover')}
        aspect={IMAGE_ASPECT[picking ?? 'cover']}
        onClose={() => setPicking(null)}
        onPicked={(uri) => {
          if (picking) void change(picking, uri);
        }}
        onRemove={picking && imageUrl ? () => void change(picking, null) : undefined}
      />
      <EditFarmSheet farm={data} visible={editing} onClose={() => setEditing(false)} onSaved={reload} />
      {summary.data ? (
        <>
          <FarmScoreSheet summary={summary.data} visible={scoreOpen} onClose={() => setScoreOpen(false)} />
          <BadgeSheet visible={badgesOpen} badges={badges.data} streakDays={summary.data.streakDays} onClose={() => setBadgesOpen(false)} />
        </>
      ) : null}
    </View>
  );
}
