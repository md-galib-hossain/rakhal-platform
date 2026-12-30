/** The animal's badges on her page, and the way into her badge profile. */
import { ListRow } from '../components/display/ListRow.tsx';
import { Card } from '../components/display/Card.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import type { AnimalBadgeCode, BadgeTimes } from './badge-model.ts';
import { BadgeStrip, useBadgeNames } from './BadgeStrip.tsx';

export function BadgesRow({ codes, times, onPress }: { codes: readonly AnimalBadgeCode[] | undefined; times?: BadgeTimes; onPress: () => void }) {
  const { t } = useLocale();
  const names = useBadgeNames(codes, times);
  return (
    <Card padding="none" style={{ marginHorizontal: 16, marginBottom: 12, overflow: 'hidden' }}>
      <ListRow
        title={t('board.badges')}
        subtitle={t('cattle.badges.hint')}
        trailing={<BadgeStrip codes={codes} times={times} size={22} />}
        accessibilityLabel={names || t('board.badges')}
        accessibilityHint={t('cattle.badges.hint')}
        onPress={onPress}
        testID="detail-badges"
      />
    </Card>
  );
}
