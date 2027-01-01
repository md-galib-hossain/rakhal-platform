/**
 * Buyer picker + "New buyer" form for the sell sheets. Same anatomy as the supplier picker: search, 48dp rows, the add
 * button in the pinned footer. A buyer carries the price per litre that the milk sheet prefills, so the form asks for it.
 * `POST /buyers` needs `finance.create`; the add button is offered only with that right.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { useToast } from '../../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../../components/forms/Chip.tsx';
import { SearchField } from '../../components/forms/SearchField.tsx';
import { TextField } from '../../components/forms/TextField.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { useSync } from '../../offline/SyncProvider.tsx';
import { can } from '../../permissions/can.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { FieldHeader, PurchasingSheetFrame } from '../../purchasing/PurchasingSheetFrame.tsx';
import { messageOf } from '../sales-model.ts';
import {
  BUYER_TYPES,
  buildBuyerBody,
  emptyBuyer,
  hasErrors,
  parseBuyerOptions,
  rateText,
  validateBuyer,
  type BuyerOption,
  type SellErrors,
} from './sell-model.ts';
import { TakaField } from './TakaField.tsx';
import { SkeletonList } from '../../components/display/Skeleton.tsx';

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

export interface BuyerPickerSheetProps {
  visible: boolean;
  selectedId: string | null;
  /** Offer "Walk-in buyer" (a sale that needs no registered buyer). */
  allowWalkIn: boolean;
  /** Offer "New buyer". */
  allowCreate: boolean;
  onSelect: (buyer: BuyerOption | null) => void;
  onClose: () => void;
  testID: string;
}

export function BuyerPickerSheet({ visible, selectedId, allowWalkIn, allowCreate, onSelect, onClose, testID }: BuyerPickerSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { client, permissions } = useAuth();
  const { tokens } = useTheme();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<BuyerOption[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [adding, setAdding] = useState(false);
  const canAdd = allowCreate && can(permissions, 'finance.create');

  useEffect(() => {
    if (!visible) return;
    setSearch('');
    setQuery('');
    setAdding(false);
  }, [visible]);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setStatus('loading');
    client
      .get<unknown>('/buyers', { query: { limit: 30, search: query === '' ? undefined : query } })
      .then((res) => {
        if (!active) return;
        setItems(parseBuyerOptions(res.data));
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [client, visible, query]);

  const pick = (buyer: BuyerOption | null) => {
    onSelect(buyer);
    onClose();
  };

  return (
    <>
      <PurchasingSheetFrame
        visible={visible && !adding}
        title={t('sales.sell.pickBuyer')}
        onClose={onClose}
        noCancel
        testID={testID}
        actions={canAdd ? [{ label: t('sales.buyer.new'), onPress: () => setAdding(true), variant: 'secondary', testID: `${testID}-add` }] : []}
      >
        <SearchField value={search} onChangeText={setSearch} placeholder={t('sales.buyer.search')} testID={`${testID}-search`} />
        {allowWalkIn ? <PickRow title={t('sales.customer.walkIn')} selected={selectedId === null} onPress={() => pick(null)} testID={`${testID}-none`} /> : null}
        {status === 'loading' ? (
          <SkeletonList rows={4} />
        ) : status === 'error' ? (
          <Text role="label" color="destructiveText">
            {t('purchasing.loadFailed')}
          </Text>
        ) : items.length === 0 ? (
          <Text role="label" color="mutedForeground" testID={`${testID}-empty`}>
            {query === '' ? t('sales.sell.noBuyers') : t('sales.buyer.noMatch')}
          </Text>
        ) : (
          <View style={{ gap: tokens.spacing.xs }}>
            {items.map((b) => (
              <PickRow
                key={b.id}
                title={b.name}
                detail={[b.rate !== null && b.rate > 0 ? t('sales.buyer.ratePer', { price: rateText(format.moneySafe, b.rate) }) : '', b.phone ?? ''].filter(Boolean).join(' · ') || undefined}
                selected={b.id === selectedId}
                onPress={() => pick(b)}
                testID={`${testID}-${b.id}`}
              />
            ))}
          </View>
        )}
      </PurchasingSheetFrame>
      <BuyerFormSheet
        visible={visible && adding}
        initialName={search}
        onClose={() => setAdding(false)}
        onSaved={(buyer) => {
          setAdding(false);
          pick(buyer);
        }}
      />
    </>
  );
}

function BuyerFormSheet({ visible, initialName, onClose, onSaved }: { visible: boolean; initialName: string; onClose: () => void; onSaved: (buyer: BuyerOption) => void }) {
  const { t } = useLocale();
  const { client } = useAuth();
  const toast = useToast();
  const offline = useSync().snapshot.state === 'offline';
  const [draft, setDraft] = useState(() => emptyBuyer(''));
  const [errors, setErrors] = useState<SellErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const guard = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setDraft(emptyBuyer(initialName.trim()));
    setErrors({});
    setFormError(null);
    setSubmitting(false);
    guard.current = false;
    // The typed search only seeds the name when the form opens.
  }, [visible]);

  const submit = async () => {
    if (guard.current) return;
    const found = validateBuyer(draft);
    setErrors(found);
    if (hasErrors(found)) return setFormError(t('sales.fixErrors'));
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await client.post<unknown>('/buyers', buildBuyerBody(draft));
      const created = parseBuyerOptions([res.data])[0];
      toast.show({ message: t('sales.buyer.saved'), tone: 'success', bottomOffset: 90 });
      if (created) onSaved(created);
      else onClose();
    } catch (error) {
      setFormError(messageOf(error) || t('sales.buyer.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('sales.buyer.new')}
      onClose={onClose}
      busy={submitting}
      error={formError}
      notice={offline ? t('sales.offlineNote') : null}
      testID="sales-buyer-form"
      actions={[{ label: t('sales.buyer.save'), onPress: () => void submit(), loading: submitting, disabled: offline, testID: 'sales-buyer-form-save' }]}
    >
      <TextField label={`${t('sales.buyer.name')} *`} value={draft.name} onChangeText={(v) => setDraft((d) => ({ ...d, name: v }))} error={errors.name ? t(errors.name) : undefined} testID="sales-buyer-form-name" />
      <TextField label={t('sales.buyer.phone')} value={draft.phone} onChangeText={(v) => setDraft((d) => ({ ...d, phone: v }))} keyboardType="phone-pad" optional testID="sales-buyer-form-phone" />
      <View style={{ gap: 6 }}>
        <FieldHeader label={t('sales.buyer.type')} required />
        <ChipGroup accessibilityLabel={t('sales.buyer.type')}>
          {BUYER_TYPES.map((type) => (
            <Chip key={type.key} label={t(type.labelKey)} selected={draft.type === type.key} onPress={() => setDraft((d) => ({ ...d, type: type.key }))} testID={`sales-buyer-form-type-${type.key}`} />
          ))}
        </ChipGroup>
      </View>
      <TakaField label={`${t('sales.sell.pricePerLitre')} *`} value={draft.rate} onChange={(v) => setDraft((d) => ({ ...d, rate: v }))} step={1} error={errors.rate ? t(errors.rate) : undefined} testID="sales-buyer-form-rate" />
    </PurchasingSheetFrame>
  );
}
