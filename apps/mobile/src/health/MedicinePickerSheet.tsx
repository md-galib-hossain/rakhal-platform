/** Search over `GET /inventory/medicines` (server search, first 20). Stock is shown before a medicine is picked. */
import { useEffect, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import { parseMedicines, type Medicine } from './case-actions-model.ts';

export function MedicinePickerSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (medicine: Medicine) => void }) {
  const { client } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const [search, setSearch] = useState('');
  const [state, setState] = useState<{ phase: 'loading' | 'error' | 'ready'; rows: Medicine[] }>({ phase: 'loading', rows: [] });

  useEffect(() => {
    if (!visible) setSearch('');
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setState((prev) => ({ phase: 'loading', rows: prev.rows }));
    const timer = setTimeout(
      () => {
        client
          .get<unknown>('/inventory/medicines', { query: { limit: 20, status: 'active', ...(search.trim() ? { search: search.trim() } : {}) } })
          .then((res) => {
            if (active) setState({ phase: 'ready', rows: parseMedicines(res.data) });
          })
          .catch(() => {
            if (active) setState({ phase: 'error', rows: [] });
          });
      },
      search ? 300 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [visible, search, client]);

  return (
    <PurchasingSheetFrame visible={visible} title={t('health.treat.pickMedicine')} onClose={onClose} testID="health-medicine-picker">
      <SearchField value={search} onChangeText={setSearch} placeholder={t('health.treat.searchMedicine')} testID="health-medicine-search" />
      {state.phase === 'loading' ? <ActivityIndicator accessibilityLabel={t('inventory.loading')} /> : null}
      {state.phase === 'error' ? (
        <Text role="label" color="destructiveText" testID="health-medicine-error">
          {t('health.treat.medicinesFailed')}
        </Text>
      ) : null}
      {state.phase === 'ready' && state.rows.length === 0 ? (
        <Text role="label" color="mutedForeground" testID="health-medicine-empty">
          {t('health.treat.noMedicine')}
        </Text>
      ) : null}
      {state.rows.map((m) => {
        const stock =
          (m.stock ?? 0) > 0
            ? t('health.treat.inStock', { stock: format.numberSafe(m.stock ?? 0), unit: m.unitSymbol })
            : t('health.treat.outOfStock');
        return (
          <PressableSurface
            key={m.id}
            accessibilityRole="button"
            accessibilityLabel={`${m.name}, ${stock}`}
            pressedStyle="overlay"
            onPress={() => onPick(m)}
            testID={`health-medicine-${m.id}`}
            style={{
              minHeight: tokens.touchTarget.min,
              justifyContent: 'center',
              paddingHorizontal: tokens.spacing.md,
              paddingVertical: tokens.spacing.sm,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.muted,
            }}
          >
            <Text role="label" weight="semibold">
              {m.name}
            </Text>
            <Text role="caption" color={(m.stock ?? 0) > 0 ? 'mutedForeground' : 'destructiveText'}>
              {stock}
            </Text>
          </PressableSurface>
        );
      })}
    </PurchasingSheetFrame>
  );
}
