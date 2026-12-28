/** Scoreboard filters: month (this season or a past one) and, when comparing with other farms, the area. Draft + Apply. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { spacing } from '../theme/tokens.ts';
import { AREAS, AREA_KEYS, monthLabel, type Area } from './scoreboard-model.ts';

export interface BoardFilterSheetProps {
  visible: boolean;
  /** Null = the running month. */
  month: string | null;
  currentMonth: string;
  pastMonths: readonly string[];
  area: Area;
  showArea: boolean;
  onApply: (next: { month: string | null; area: Area }) => void;
  onClose: () => void;
}

export function BoardFilterSheet({ visible, month, currentMonth, pastMonths, area, showArea, onApply, onClose }: BoardFilterSheetProps) {
  const { t, locale, digits } = useLocale();
  const [draftMonth, setDraftMonth] = useState(month);
  const [draftArea, setDraftArea] = useState(area);
  useEffect(() => {
    if (!visible) return;
    setDraftMonth(month);
    setDraftArea(area);
  }, [visible, month, area]);

  const finish = (next: { month: string | null; area: Area }) => {
    onApply(next);
    onClose();
  };

  return (
    <HealthSheetFrame
      visible={visible}
      title={t('board.filter.title')}
      onClose={onClose}
      testID="board-filter-sheet"
      noCancel
      actions={[
        { label: t('tasks.filter.reset'), onPress: () => finish({ month: null, area: 'national' }), variant: 'secondary', testID: 'board-filter-reset' },
        { label: t('tasks.filter.apply'), onPress: () => finish({ month: draftMonth, area: draftArea }), testID: 'board-filter-apply' },
      ]}
    >
      {showArea ? (
        <View style={{ gap: spacing.xs }}>
          <Text role="label">{t('board.filter.area')}</Text>
          <ChipGroup accessibilityLabel={t('board.filter.area')}>
            {AREAS.map((a) => (
              <Chip key={a} label={t(AREA_KEYS[a])} selected={draftArea === a} onPress={() => setDraftArea(a)} testID={`board-area-${a}`} />
            ))}
          </ChipGroup>
        </View>
      ) : null}
      <View style={{ gap: spacing.xs }}>
        <Text role="label">{t('board.filter.season')}</Text>
        <ChipGroup accessibilityLabel={t('board.filter.season')}>
          {[null, ...pastMonths].map((m) => (
            <Chip
              key={m ?? 'now'}
              label={monthLabel(m ?? currentMonth, locale, digits)}
              selected={draftMonth === m}
              onPress={() => setDraftMonth(m)}
              testID={`board-month-${m ?? 'now'}`}
            />
          ))}
        </ChipGroup>
      </View>
    </HealthSheetFrame>
  );
}
