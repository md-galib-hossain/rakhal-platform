/** Pieces shared by the animal and the farm explanation: the big score, one part with its bar, and the rules list. */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Card } from '../components/display/Card.tsx';
import { AnimatedBar } from '../components/motion/AnimatedBar.tsx';
import { AnimatedNumber } from '../components/motion/AnimatedNumber.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing } from '../theme/tokens.ts';
import { points } from './scoreboard-model.ts';

export function BigScore({ score, note, testID }: { score: number | null; note: string | null; testID: string }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: score === null ? colors.border : colors.primaryEdge,
        backgroundColor: score === null ? colors.muted : colors.successTint,
      }}
    >
      {score === null ? (
        <Text role="title" testID={testID}>
          {t('aqr.noScore')}
        </Text>
      ) : (
        <>
          <AnimatedNumber role="h1" color="primaryText" value={score} digits={1} format={(n) => points(n, format)} fromZero testID={testID} />
          <Text color="primaryText">{t('aqr.outOf')}</Text>
        </>
      )}
      {note ? (
        <Text role="label" style={{ width: '100%' }} testID={`${testID}-note`}>
          {note}
        </Text>
      ) : null}
    </View>
  );
}

export function PartCard({
  title,
  value,
  max,
  children,
  testID,
}: {
  title: string;
  value: number | null;
  max: number;
  children?: ReactNode;
  testID: string;
}) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  return (
    <Card testID={testID} style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.xs }}>
        <Text role="title" style={{ flexGrow: 1 }}>
          {title}
        </Text>
        <Text role="label">
          {t('aqr.partPoints', { points: value === null ? '—' : points(value, format), max: points(max, format) })}
        </Text>
      </View>
      <AnimatedBar
        fraction={value === null || max <= 0 ? 0 : value / max}
        fillColor={colors.primary}
        trackStyle={{ height: 8, borderRadius: 4, backgroundColor: colors.secondary }}
        fromZero
      />
      {children}
    </Card>
  );
}

export function RulesCard({ rules, testID }: { rules: readonly string[]; testID: string }) {
  const { t } = useLocale();
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.muted }}>
      <Text role="title" accessibilityRole="header">
        {t('aqr.rules.title')}
      </Text>
      {rules.map((rule) => (
        <Text key={rule}>{rule}</Text>
      ))}
    </View>
  );
}
