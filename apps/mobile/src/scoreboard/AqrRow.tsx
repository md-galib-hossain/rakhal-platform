/** The AQR of an animal on her page; opens the explanation. Also the way in for screen readers (the card is one button). */
import { ListRow } from '../components/display/ListRow.tsx';
import { Card } from '../components/display/Card.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useBoardText } from './useBoardText.ts';
import { points } from './scoreboard-model.ts';

export function AqrRow({ score, onPress }: { score: number | null; onPress: () => void }) {
  const { t } = useBoardText();
  const format = useFormat();
  const value = score === null ? '—' : points(score, format);
  return (
    <Card padding="none" style={{ marginHorizontal: 16, marginBottom: 12, overflow: 'hidden' }}>
      <ListRow
        title={t('aqr.detailTitle')}
        subtitle={t('aqr.detailHint')}
        trailing={<Text role="title">{value}</Text>}
        accessibilityLabel={`${t('aqr.detailTitle')}, ${score === null ? t('aqr.noScore') : t('aqr.partPoints', { points: value, max: format.numberSafe(100) })}`}
        accessibilityHint={t('aqr.open')}
        onPress={onPress}
        testID="detail-aqr"
      />
    </Card>
  );
}
