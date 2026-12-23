/**
 * Purchasing pickers (T-20261221-galib-02): `DateField` (quick chips + calendar), `SupplierPickerSheet` (search, plus
 * "New supplier" for a role that may write suppliers: `settings.update`) and `ItemPickerSheet` (search over medicines,
 * feed or equipment; feed items can be created in place through the inventory `FeedFormSheet`, medicine and equipment are
 * created in Inventory because their forms need a batch / expiry flow of their own). Pinned-footer sheets, 48dp rows.
 */
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { SearchField } from '../components/forms/SearchField.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { DatePickerSheet } from '../components/picker/DatePickerSheet.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { FeedFormSheet } from '../inventory/FeedEquipFormSheets.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader, PurchasingSheetFrame } from './PurchasingSheetFrame.tsx';
import { SupplierFormSheet } from './SupplierSheets.tsx';
import { ITEM_ENDPOINT, ITEM_KIND_KEY, filterSuppliers, parseDay, parseItemOptions, type ItemKind, type ItemOption } from './purchasing-model.ts';
import { useSuppliers } from './usePurchasing.ts';

/* ------------------------------------------------------------------ date */

export interface DateFieldProps {
  label: string;
  value: string;
  onChange: (day: string) => void;
  /** Quick chips before the calendar chip; `value: ''` clears the date. */
  quick: readonly { label: string; value: string }[];
  required?: boolean;
  minDate?: string;
  maxDate?: string;
  error?: string;
  testID: string;
}

export function DateField({ label, value, onChange, quick, required = false, minDate, maxDate, error, testID }: DateFieldProps) {
  const { t } = useLocale();
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const isQuick = quick.some((q) => q.value === value);
  const picked = !isQuick && value !== '';
  const date = parseDay(value);
  return (
    <View style={{ gap: 6 }}>
      <FieldHeader label={label} required={required} />
      <ChipGroup accessibilityLabel={label}>
        {quick.map((q) => (
          <Chip key={q.label} label={q.label} selected={value === q.value} onPress={() => onChange(q.value)} testID={`${testID}-${q.label}`} />
        ))}
        <Chip
          label={picked && date ? format.dateSafe(date) : t('tasks.create.duePick')}
          selected={picked}
          onPress={() => setOpen(true)}
          testID={testID}
        />
      </ChipGroup>
      {error ? (
        <Text role="caption" color="destructiveText" testID={`${testID}-error`}>
          {error}
        </Text>
      ) : null}
      <DatePickerSheet
        visible={open}
        mode="single"
        value={value || null}
        title={label}
        minDate={minDate}
        maxDate={maxDate}
        onClose={() => setOpen(false)}
        onConfirmSingle={(d) => {
          if (d) onChange(d.slice(0, 10));
          setOpen(false);
        }}
        testID={`${testID}-sheet`}
      />
    </View>
  );
}

/* ------------------------------------------------------------------ rows */

function PickRow({ title, detail, selected, onPress, testID }: { title: string; detail?: string; selected?: boolean; onPress: () => void; testID: string }) {
  const { colors, tokens } = useTheme();
  return (
    <PressableSurface
      accessibilityRole="button"
      accessibilityState={{ selected: selected === true }}
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      pressedStyle="overlay"
      onPress={onPress}
      testID={testID}
      style={{
        minHeight: tokens.touchTarget.min,
        paddingHorizontal: tokens.spacing.sm,
        paddingVertical: tokens.spacing.xs,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: selected ? colors.primaryEdge : colors.border,
        backgroundColor: selected ? colors.successTint : colors.muted,
        justifyContent: 'center',
      }}
    >
      <Text role="label" weight="semibold" color="foreground">
        {title}
      </Text>
      {detail ? (
        <Text role="caption" color="mutedForeground">
          {detail}
        </Text>
      ) : null}
    </PressableSurface>
  );
}

/* ------------------------------------------------------------------ supplier */

export interface PickedSupplier {
  id: string;
  name: string;
}

export interface SupplierPickerSheetProps {
  visible: boolean;
  selectedId: string | null;
  onSelect: (supplier: PickedSupplier) => void;
  onClose: () => void;
  /** Offer "None" (an expense or a cash purchase needs no supplier). */
  onClear?: () => void;
}

export function SupplierPickerSheet({ visible, selectedId, onSelect, onClose, onClear }: SupplierPickerSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens } = useTheme();
  const { permissions } = useAuth();
  const canAdd = can(permissions, 'settings.update');
  const data = useSuppliers(visible);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (visible) setSearch('');
  }, [visible]);

  const rows = useMemo(() => filterSuppliers(data.rows, search).filter((s) => s.active), [data.rows, search]);

  return (
    <>
      <PurchasingSheetFrame
        visible={visible}
        title={t('purchasing.supplier.pick')}
        onClose={onClose}
        noCancel
        testID="purchasing-supplier-picker"
        actions={
          canAdd
            ? [{ label: t('purchasing.supplier.add'), onPress: () => setAdding(true), variant: 'secondary', testID: 'purchasing-supplier-picker-add' }]
            : []
        }
      >
        <SearchField value={search} onChangeText={setSearch} placeholder={t('purchasing.supplier.search')} testID="purchasing-supplier-picker-search" />
        {onClear ? (
          <PickRow title={t('purchasing.supplier.none')} selected={selectedId === null} onPress={() => { onClear(); onClose(); }} testID="purchasing-supplier-picker-none" />
        ) : null}
        {data.status === 'loading' ? (
          <ActivityIndicator accessibilityLabel={t('inventory.loading')} />
        ) : data.status === 'error' ? (
          <Text role="label" color="destructiveText">
            {t('purchasing.loadFailed')}
          </Text>
        ) : rows.length === 0 ? (
          <Text role="label" color="mutedForeground" testID="purchasing-supplier-picker-empty">
            {t('purchasing.supplier.noMatch')}
          </Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {rows.map((s) => (
              <PickRow
                key={s.id}
                title={s.name}
                detail={s.payable > 0 ? `${t('purchasing.supplier.owedToThem')} ${format.moneySafe(s.payable)}` : (s.phone ?? undefined)}
                selected={s.id === selectedId}
                onPress={() => {
                  onSelect({ id: s.id, name: s.name });
                  onClose();
                }}
                testID={`purchasing-supplier-picker-${s.id}`}
              />
            ))}
          </View>
        )}
      </PurchasingSheetFrame>
      <SupplierFormSheet
        visible={adding}
        mode="create"
        onClose={() => setAdding(false)}
        onSaved={(created) => {
          setAdding(false);
          if (created) {
            onSelect(created);
            onClose();
          }
          data.reload();
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ item */

export interface ItemPickerSheetProps {
  visible: boolean;
  kind: ItemKind;
  onSelect: (item: ItemOption) => void;
  onClose: () => void;
}

export function ItemPickerSheet({ visible, kind, onSelect, onClose }: ItemPickerSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const { tokens } = useTheme();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<ItemOption[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setQuery('');
  }, [visible, kind]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setStatus('loading');
    client
      .get<unknown>(ITEM_ENDPOINT[kind], { query: { limit: 30, search: query === '' ? undefined : query } })
      .then((res) => {
        if (!active) return;
        setItems(parseItemOptions(kind, res.data));
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [client, visible, kind, query]);

  return (
    <>
      <PurchasingSheetFrame
        visible={visible}
        title={t('purchasing.item.pick')}
        subtitle={t(ITEM_KIND_KEY[kind])}
        onClose={onClose}
        noCancel
        testID="purchasing-item-picker"
        actions={
          kind === 'FEED'
            ? [{ label: t('purchasing.item.newFeed'), onPress: () => setCreating(true), variant: 'secondary', testID: 'purchasing-item-picker-new' }]
            : []
        }
      >
        <SearchField value={search} onChangeText={setSearch} placeholder={t('purchasing.item.search')} testID="purchasing-item-picker-search" />
        {kind !== 'FEED' ? (
          <Text role="caption" color="mutedForeground" testID="purchasing-item-picker-hint">
            {t('purchasing.item.addInInventory')}
          </Text>
        ) : null}
        {status === 'loading' ? (
          <ActivityIndicator accessibilityLabel={t('inventory.loading')} />
        ) : status === 'error' ? (
          <Text role="label" color="destructiveText">
            {t('purchasing.loadFailed')}
          </Text>
        ) : items.length === 0 ? (
          <Text role="label" color="mutedForeground" testID="purchasing-item-picker-empty">
            {t('purchasing.item.noMatch')}
          </Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {items.map((item) => (
              <PickRow
                key={item.id}
                title={item.name}
                detail={[item.unit, item.cost !== null && item.cost > 0 ? format.moneySafe(item.cost) : ''].filter(Boolean).join(' · ') || undefined}
                onPress={() => {
                  onSelect(item);
                  onClose();
                }}
                testID={`purchasing-item-picker-${item.id}`}
              />
            ))}
          </View>
        )}
      </PurchasingSheetFrame>
      <FeedFormSheet
        visible={creating}
        mode="create"
        initialName={search}
        onClose={() => setCreating(false)}
        onSuccess={(_message, created) => {
          setCreating(false);
          if (created) {
            onSelect({ id: created.id, kind: 'FEED', name: created.name, unit: '', cost: null });
            onClose();
          }
        }}
      />
    </>
  );
}
