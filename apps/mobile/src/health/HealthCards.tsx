/** The four figures above the Healthcare tabs. Each one opens where that number can be acted on. */
import { View } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import type { HealthSummary } from './health-model.ts';

export interface HealthCardsProps {
  /** `null` until the summary arrives; the cards then show a dash. */
  summary: HealthSummary | null;
  onHealthy: () => void;
  onSick: () => void;
  onDue: () => void;
  onHeld: () => void;
}

export function HealthCards({ summary, onHealthy, onSick, onDue, onHeld }: HealthCardsProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const count = (n: number | undefined) => (n === undefined ? '—' : format.numberSafe(n));

  const pct = summary?.herd.healthyPct;
  const healthy = pct === null || pct === undefined ? '—' : `${format.numberSafe(pct)}%`;
  const of = summary ? t('health.overview.healthyOf', { healthy: count(summary.herd.healthy), total: count(summary.herd.animals) }) : '';

  const card = (testID: string, label: string, value: string, onPress: () => void, detail = '', warn = false) => (
    <PressableSurface
      accessibilityRole="button"
      accessibilityLabel={[label, value, detail].filter(Boolean).join(', ')}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={{
        flex: 1,
        minHeight: tokens.touchTarget.min,
        justifyContent: 'center',
        paddingHorizontal: tokens.spacing.md,
        paddingVertical: tokens.spacing.xs,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: warn ? colors.warningText : colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: tokens.spacing.xs }}>
        {warn ? <Glyph name="exclamation" size={16} color="warningText" /> : null}
        <Text role="title" weight="semibold" color={warn ? 'warningText' : undefined}>
          {value}
        </Text>
        {detail ? (
          <Text role="caption" color="mutedForeground" style={{ flexShrink: 1 }}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Text role="caption" color={warn ? 'warningText' : 'mutedForeground'}>
        {label}
      </Text>
    </PressableSurface>
  );

  const row = { flexDirection: 'row' as const, gap: tokens.spacing.sm };
  return (
    <View style={{ gap: tokens.spacing.sm }} testID="health-cards">
      <View style={row}>
        {card('health-herd', t('health.overview.healthy'), healthy, onHealthy, of)}
        {card('health-card-sick', t('health.overview.sick'), count(summary?.sickAnimals), onSick)}
      </View>
      <View style={row}>
        {card('health-card-due', t('health.overview.due'), count(summary?.dueAnimals), onDue)}
        {card('health-held-line', t('health.overview.held'), count(summary?.heldAnimals), onHeld, '', (summary?.heldAnimals ?? 0) > 0)}
      </View>
    </View>
  );
}
