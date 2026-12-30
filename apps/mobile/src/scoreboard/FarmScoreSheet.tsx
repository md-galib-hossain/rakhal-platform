/** How the farm score is counted, with this farm's own numbers in every rule. */
import type { MessageKey } from '../i18n/messages.ts';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useBoardText } from './useBoardText.ts';
import { BigScore, PartCard } from './ScoreParts.tsx';
import { FARM_PART_KEYS, changeText, points, type FarmPartKey, type Summary } from './scoreboard-model.ts';

const RULE_KEYS: Record<FarmPartKey, MessageKey> = {
  milk: 'board.farmRules.milk',
  health: 'board.farmRules.health',
  breeding: 'board.farmRules.breeding',
  records: 'board.farmRules.records',
};

export function FarmScoreSheet({ summary, visible, onClose }: { summary: Summary; visible: boolean; onClose: () => void }) {
  const { t } = useBoardText();
  const format = useFormat();
  const n = (value: number) => points(value, format);
  return (
    <HealthSheetFrame visible={visible} title={t('board.farmScore')} subtitle={[summary.farmName, summary.farmPublicId].filter(Boolean).join(' · ')} onClose={onClose} testID="farm-score-sheet">
      <BigScore
        score={summary.score}
        note={
          summary.score === null
            ? t('board.farmLocked', { needed: n(summary.minLoggedDays), window: n(summary.windowDays), logged: n(summary.loggedDays) })
            : changeText(summary.score, summary.previousScore, t, format)
        }
        testID="farm-score"
      />
      {summary.parts.map((part) => (
        <PartCard key={part.key} title={t(FARM_PART_KEYS[part.key])} value={part.points} max={part.max} testID={`farm-part-${part.key}`}>
          <Text>
            {t(RULE_KEYS[part.key], {
              full: n(summary.fullLitres),
              litres: summary.litresPerCow === null ? '—' : n(summary.litresPerCow),
              logged: n(summary.loggedDays),
              window: n(summary.windowDays),
            })}
          </Text>
        </PartCard>
      ))}
      <Text color="mutedForeground">{t('board.farmRules.size')}</Text>
      <Text color="mutedForeground">{t('board.farmRules.tie')}</Text>
    </HealthSheetFrame>
  );
}
