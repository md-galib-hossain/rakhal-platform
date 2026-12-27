/**
 * Joining the board with other farms: says exactly what they will see, asks for the district (needed for the district and
 * division lists) and joins on "Agree". District picking swaps the sheet's body, so no second sheet covers this one.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ListRow } from '../components/display/ListRow.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { spacing } from '../theme/tokens.ts';
import { DISTRICTS, districtByName } from './districts.ts';

export interface JoinSheetProps {
  visible: boolean;
  district: string | null;
  onClose: () => void;
  onJoined: () => void;
}

export function JoinSheet({ visible, district, onClose, onJoined }: JoinSheetProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const toast = useToast();
  const [chosen, setChosen] = useState(district);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setChosen(district);
    setPicking(false);
    setSearch('');
    setError(false);
  }, [visible, district]);

  const known = districtByName(chosen);
  const label = known ? t(known.labelKey) : chosen;

  async function join() {
    if (!chosen || saving) return;
    setSaving(true);
    setError(false);
    try {
      if (known && chosen !== district) {
        await client.patch('/settings/farm', { district: known.name, division: known.division });
      }
      await client.post('/scoreboard/join', { accept_data_visibility_terms: true });
      toast.show({ message: t('board.join.done'), tone: 'success', bottomOffset: 90 });
      onJoined();
      onClose();
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  }

  if (picking) {
    const q = search.trim().toLowerCase();
    const rows = DISTRICTS.map((d) => ({ d, label: t(d.labelKey) }))
      .filter((r) => !q || r.label.toLowerCase().includes(q) || r.d.name.toLowerCase().includes(q))
      .sort((a, b) => a.label.localeCompare(b.label));
    return (
      <HealthSheetFrame
        visible={visible}
        title={t('board.join.chooseDistrict')}
        onClose={() => setPicking(false)}
        testID="join-sheet"
        noCancel
        actions={[{ label: t('common.back'), onPress: () => setPicking(false), variant: 'secondary', testID: 'join-district-back' }]}
      >
        <SearchField value={search} onChangeText={setSearch} placeholder={t('board.district.search')} testID="join-district-search" />
        <View>
          {rows.map(({ d, label: name }) => (
            <ListRow
              key={d.name}
              title={name}
              selected={known?.name === d.name}
              showChevron={false}
              divider
              onPress={() => {
                setChosen(d.name);
                setPicking(false);
              }}
              testID={`join-district-${d.name}`}
            />
          ))}
          {rows.length === 0 ? <Text color="mutedForeground">{t('board.district.empty')}</Text> : null}
        </View>
      </HealthSheetFrame>
    );
  }

  return (
    <HealthSheetFrame
      visible={visible}
      title={t('board.join.title')}
      onClose={onClose}
      busy={saving}
      error={error ? t('board.join.failed') : null}
      testID="join-sheet"
      actions={[{ label: t('board.join.agree'), onPress: () => void join(), loading: saving, disabled: !chosen, testID: 'join-agree' }]}
    >
      <View style={{ gap: spacing.sm }}>
        <Text>{t('board.join.shown')}</Text>
        <Text>{t('board.join.hidden')}</Text>
        <Text>{t('board.join.leaveAny')}</Text>
      </View>
      <ListRow
        title={t('board.join.district')}
        subtitle={label ?? t('board.join.chooseDistrict')}
        accessibilityLabel={`${t('board.join.district')}, ${label ?? t('board.join.chooseDistrict')}`}
        onPress={() => {
          setSearch('');
          setPicking(true);
        }}
        testID="join-district"
      />
    </HealthSheetFrame>
  );
}
