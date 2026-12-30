/**
 * Name, description and location. District picking swaps the sheet's body (as in the join sheet), and the stored value
 * is the English district name, so rankings keep grouping it.
 */
import { NetworkError } from '@rakhal/api-client';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ListRow } from '../components/display/ListRow.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { HealthSheetFrame } from '../health/HealthSheetFrame.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { DISTRICTS, districtByName } from '../scoreboard/districts.ts';
import { spacing } from '../theme/tokens.ts';
import type { FarmProfile } from './farm-profile-model.ts';

export function EditFarmSheet({ farm, visible, onClose, onSaved }: { farm: FarmProfile; visible: boolean; onClose: () => void; onSaved: () => void }) {
  const { client } = useAuth();
  const { t } = useLocale();
  const toast = useToast();
  const [name, setName] = useState(farm.name);
  const [description, setDescription] = useState(farm.description ?? '');
  const [district, setDistrict] = useState(farm.district);
  const [upazila, setUpazila] = useState(farm.upazila ?? '');
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'offline' | 'failed' | null>(null);

  // Filled when the sheet opens, not on every reload behind it: that would wipe what is being typed.
  useEffect(() => {
    if (!visible) return;
    setName(farm.name);
    setDescription(farm.description ?? '');
    setDistrict(farm.district);
    setUpazila(farm.upazila ?? '');
    setPicking(false);
    setError(null);
  }, [visible]);

  const known = districtByName(district);
  const districtLabel = known ? t(known.labelKey) : district;

  async function save() {
    if (saving || !name.trim()) return;
    setSaving(true);
    setError(null);
    // Only what changed: an untouched old district text is left as it is.
    const body: Record<string, string> = {};
    if (name.trim() !== farm.name) body.farm_name = name.trim();
    if (description.trim() !== (farm.description ?? '')) body.description = description.trim();
    if (upazila.trim() !== (farm.upazila ?? '')) body.upazila = upazila.trim();
    if (known && district !== farm.district) {
      body.district = known.name;
      body.division = known.division;
    }
    try {
      if (Object.keys(body).length > 0) {
        await client.patch('/settings/farm', body);
        toast.show({ message: t('farm.profile.saved'), tone: 'success', bottomOffset: 90 });
        onSaved();
      }
      onClose();
    } catch (cause) {
      setError(cause instanceof NetworkError ? 'offline' : 'failed');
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
        testID="farm-edit-sheet"
        noCancel
        actions={[{ label: t('common.back'), onPress: () => setPicking(false), variant: 'secondary', testID: 'farm-district-back' }]}
      >
        <SearchField value={search} onChangeText={setSearch} placeholder={t('board.district.search')} testID="farm-district-search" />
        <View>
          {rows.map(({ d, label }) => (
            <ListRow
              key={d.name}
              title={label}
              selected={known?.name === d.name}
              showChevron={false}
              divider
              onPress={() => {
                setDistrict(d.name);
                setPicking(false);
              }}
              testID={`farm-district-${d.name}`}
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
      title={t('farm.profile.editDetails')}
      onClose={onClose}
      busy={saving}
      error={error ? t(error === 'offline' ? 'farm.profile.offline' : 'farm.profile.saveFailed') : null}
      testID="farm-edit-sheet"
      actions={[{ label: t('common.save'), onPress: () => void save(), loading: saving, disabled: !name.trim(), testID: 'farm-edit-save' }]}
    >
      <View style={{ gap: spacing.md }}>
        <TextField label={t('farm.profile.name')} value={name} onChangeText={setName} maxLength={100} testID="farm-edit-name" />
        <TextField label={t('farm.profile.about')} value={description} onChangeText={setDescription} maxLength={500} multiline optional testID="farm-edit-about" />
        <ListRow
          title={t('board.join.district')}
          subtitle={districtLabel ?? t('board.join.chooseDistrict')}
          accessibilityLabel={`${t('board.join.district')}, ${districtLabel ?? t('board.join.chooseDistrict')}`}
          onPress={() => {
            setSearch('');
            setPicking(true);
          }}
          testID="farm-edit-district"
        />
        <TextField label={t('farm.profile.upazila')} value={upazila} onChangeText={setUpazila} maxLength={80} optional testID="farm-edit-upazila" />
      </View>
    </HealthSheetFrame>
  );
}
