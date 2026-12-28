/**
 * Why an animal has her AQR (T-20261227-galib-11): `GET /cattle/:id/aqr`, part by part and line by line, then the rules
 * with the numbers the server used. Opens from the AQR box of an animal card, the animal's page and the Scoreboard.
 */
import { NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { SkeletonList } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useBoardText } from './useBoardText.ts';
import { spacing } from '../theme/tokens.ts';
import { BigScore, PartCard, RulesCard } from './ScoreParts.tsx';
import { BADGE_KEYS, PART_KEYS, changeText, lineText, missingText, parseAqr, ruleTexts, signed, type AqrBreakdown, type BadgeCode } from './scoreboard-model.ts';

export interface AqrSheetProps {
  /** Null = closed. */
  animal: { id: string; name: string } | null;
  onClose: () => void;
  /** Adds an "Open animal" button (from the Scoreboard). */
  onOpenAnimal?: (id: string) => void;
}

type State = { id: string; phase: 'ready'; data: AqrBreakdown } | { id: string; phase: 'error'; offline: boolean };

export function AqrSheet({ animal, onClose, onOpenAnimal }: AqrSheetProps) {
  const { client } = useAuth();
  const { t: plain } = useLocale();
  const { t } = useBoardText();
  const format = useFormat();
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Keeps the title and the content while the sheet slides out.
  const [last, setLast] = useState(animal);
  if (animal && (animal.id !== last?.id || animal.name !== last.name)) setLast(animal);
  const id = animal?.id ?? null;

  useEffect(() => {
    if (!id) return;
    let active = true;
    setState(null);
    client
      .get<unknown>(`/cattle/${encodeURIComponent(id)}/aqr`)
      .then((res) => {
        if (active) setState({ id, phase: 'ready', data: parseAqr(res.data) });
      })
      .catch((error: unknown) => {
        if (active) setState({ id, phase: 'error', offline: error instanceof NetworkError });
      });
    return () => {
      active = false;
    };
  }, [client, id, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const shown = state && state.id === last?.id ? state : null;
  const data = shown?.phase === 'ready' ? shown.data : null;

  return (
    <HealthSheetFrame
      visible={animal !== null}
      title={plain('aqr.title', { name: last?.name ?? '' })}
      subtitle={data ? [data.publicId, data.tag === data.name ? null : data.tag].filter(Boolean).join(' · ') || undefined : undefined}
      onClose={onClose}
      testID="aqr-sheet"
      noCancel
      actions={
        onOpenAnimal
          ? [{ label: t('aqr.openAnimal'), onPress: () => last && onOpenAnimal(last.id), variant: 'secondary', testID: 'aqr-open-animal' }]
          : []
      }
    >
      {shown?.phase === 'error' ? (
        <ErrorState kind={shown.offline ? 'network' : 'generic'} onRetry={retry} testID="aqr-error" />
      ) : data ? (
        <>
          <BigScore
            score={data.score}
            note={data.missing ? missingText(data.missing, t, format) : changeText(data.score, data.previousScore, t, format)}
            testID="aqr-score"
          />
          {data.badges.length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }} testID="aqr-badges">
              {data.badges.filter((b, i, all) => all.findIndex((o) => o.code === b.code) === i).map((b) => {
                const label = BADGE_KEYS[b.code as BadgeCode] as MessageKey | undefined;
                return label ? <StatusBadge key={`${b.code}-${b.key}`} tone="success" label={t(label)} /> : null;
              })}
            </View>
          ) : null}
          {data.parts.map((part) => (
            <PartCard key={part.key} title={t(PART_KEYS[part.key])} value={part.points} max={part.max} testID={`aqr-part-${part.key}`}>
              {part.lines.map((line, i) => {
                const text = lineText(line, t, format);
                const value = signed(line.points, format);
                return (
                  <View key={`${line.code}-${i}`} accessible accessibilityLabel={`${text}, ${value}`} style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <Text style={{ flex: 1 }}>{text}</Text>
                    <Text role="label" color={line.points < 0 ? 'destructiveText' : 'foreground'}>
                      {value}
                    </Text>
                  </View>
                );
              })}
            </PartCard>
          ))}
          {data.category ? <RulesCard rules={ruleTexts(data.category, data.rules, t, format)} testID="aqr-rules" /> : null}
        </>
      ) : (
        <SkeletonList rows={4} />
      )}
    </HealthSheetFrame>
  );
}
