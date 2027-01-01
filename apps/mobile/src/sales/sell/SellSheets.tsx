/**
 * Sell sheets (T-20261222-galib-16): a type chooser plus one form sheet per sale type (milk dispatch, manure, stock item,
 * animal, other income). Online only (ADR-006 section 2). Each form sends ONE call with an `Idempotency-Key` made when
 * the sheet opens (a failed write releases the key on the server, so a retry reuses it); a synchronous ref guard stops a
 * double tap from posting twice. The pay-now part is optional: empty = the whole amount stays on credit.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { useToast } from '../../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../../components/forms/Chip.tsx';
import { TextField } from '../../components/forms/TextField.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { todayIso } from '../../cattle/cattle-detail-model.ts';
import { AnimalPickerModal } from '../../events/AnimalPickerModal.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { ListPickerSheet, SelectRow } from '../../inventory/InventoryPickers.tsx';
import { NumberField } from '../../inventory/NumberField.tsx';
import { useSync } from '../../offline/SyncProvider.tsx';
import { can } from '../../permissions/can.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { DateField, ItemPickerSheet } from '../../purchasing/Pickers.tsx';
import { FieldHeader, InfoLine, PurchasingSheetFrame } from '../../purchasing/PurchasingSheetFrame.tsx';
import { ITEM_KINDS, ITEM_KIND_KEY } from '../../purchasing/purchasing-model.ts';
import { PAY_METHODS, addDays, messageOf, newIdempotencyKey } from '../sales-model.ts';
import {
  SELL_KINDS,
  animalPath,
  buildAnimalBody,
  buildIncomeBody,
  buildManureBody,
  buildMilkBody,
  buildStockBody,
  emptyAnimal,
  emptyIncome,
  emptyManure,
  emptyMilk,
  emptyStock,
  hasErrors,
  milkTotal,
  rateText,
  parseCategoryOptions,
  sellKindsFor,
  stockTotal,
  validateAnimal,
  validateIncome,
  validateManure,
  validateMilk,
  validateStock,
  type PaidPart,
  type SellErrors,
  type SellKind,
} from './sell-model.ts';
import { BuyerPickerSheet } from './BuyerSheets.tsx';
import { TakaField } from './TakaField.tsx';

/* ------------------------------------------------------------------ shared bits */

/** Posts one sale with a stable key per open sheet and a synchronous double-tap guard. */
function useSellPost(visible: boolean) {
  const { t } = useLocale();
  const { client } = useAuth();
  const toast = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const guard = useRef(false);
  const key = useRef('');

  useEffect(() => {
    if (!visible) return;
    setSubmitting(false);
    setFormError(null);
    guard.current = false;
    key.current = newIdempotencyKey();
  }, [visible]);

  const send = useCallback(
    async (path: string, body: Record<string, unknown>, onSaved: () => void) => {
      if (guard.current) return;
      guard.current = true;
      setSubmitting(true);
      setFormError(null);
      try {
        await client.post(path, body, { headers: { 'Idempotency-Key': key.current } });
        toast.show({ message: t('sales.sell.saved'), tone: 'success', bottomOffset: 90 });
        onSaved();
      } catch (error) {
        setFormError(messageOf(error) || t('sales.sell.failed'));
        guard.current = false;
      } finally {
        setSubmitting(false);
      }
    },
    [client, t, toast],
  );

  return { submitting, formError, setFormError, send };
}

function useOptions<T>(path: string, query: Record<string, string | number>, parse: (data: unknown) => T[], visible: boolean) {
  const { client } = useAuth();
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoading(true);
    client
      .get<unknown>(path, { query })
      .then((res) => {
        if (active) setItems(parse(res.data));
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // `query` and `parse` are constants at every call site.
  }, [client, path, visible]);
  return { items, loading };
}

const NO_QUERY = {};

/** Optional "paid now" block: amount, method, and the date of the sale. */
function PaidFields({ paid, onChange, errors, today, testID, hint }: { paid: PaidPart; onChange: (p: PaidPart) => void; errors: SellErrors; today: string; testID: string; hint?: string }) {
  const { t } = useLocale();
  return (
    <>
      <TakaField
        label={t('sales.sell.receivedNow')}
        value={paid.received}
        onChange={(v) => onChange({ ...paid, received: v })}
        optional
        hint={hint ?? t('sales.sell.receivedHint')}
        error={errors.received ? t(errors.received) : undefined}
        testID={`${testID}-received`}
      />
      {paid.received !== null && paid.received > 0 ? (
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('sales.receive.method')} required />
          <ChipGroup accessibilityLabel={t('sales.receive.method')}>
            {PAY_METHODS.map((m) => (
              <Chip key={m.key} label={t(m.labelKey)} selected={paid.method === m.key} onPress={() => onChange({ ...paid, method: m.key })} testID={`${testID}-method-${m.key}`} />
            ))}
          </ChipGroup>
        </View>
      ) : null}
      <DateField
        label={t('sales.sell.date')}
        required
        value={paid.date}
        onChange={(v) => onChange({ ...paid, date: v })}
        quick={[
          { label: t('tasks.create.dueToday'), value: today },
          { label: t('purchasing.date.yesterday'), value: addDays(today, -1) },
        ]}
        maxDate={today}
        error={errors.date ? t(errors.date) : undefined}
        testID={`${testID}-date`}
      />
    </>
  );
}

interface FormProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function FormFrame({ visible, title, onClose, submitting, error, offline, onSubmit, testID, children }: { visible: boolean; title: string; onClose: () => void; submitting: boolean; error: string | null; offline: boolean; onSubmit: () => void; testID: string; children: ReactNode }) {
  const { t } = useLocale();
  return (
    <PurchasingSheetFrame
      visible={visible}
      title={title}
      onClose={onClose}
      busy={submitting}
      error={error}
      notice={offline ? t('sales.offlineNote') : null}
      testID={testID}
      actions={[{ label: t('sales.sell.save'), onPress: onSubmit, loading: submitting, disabled: offline, testID: `${testID}-save` }]}
    >
      {children}
    </PurchasingSheetFrame>
  );
}

function useOffline(): boolean {
  return useSync().snapshot.state === 'offline';
}

/* ------------------------------------------------------------------ manure */

export function ManureSheet({ visible, onClose, onSaved }: FormProps) {
  const { t } = useLocale();
  const offline = useOffline();
  const today = todayIso();
  const post = useSellPost(visible);
  const [draft, setDraft] = useState(() => emptyManure(today));
  const [errors, setErrors] = useState<SellErrors>({});
  useEffect(() => {
    if (!visible) return;
    setDraft(emptyManure(todayIso()));
    setErrors({});
  }, [visible]);

  const submit = () => {
    const found = validateManure(draft, today);
    setErrors(found);
    if (hasErrors(found)) return post.setFormError(t('sales.fixErrors'));
    void post.send('/sales/manure', buildManureBody(draft), onSaved);
  };

  return (
    <FormFrame visible={visible} title={t('sales.sell.manure')} onClose={onClose} submitting={post.submitting} error={post.formError} offline={offline} onSubmit={submit} testID="sales-manure">
      <TakaField label={`${t('sales.sell.total')} *`} value={draft.total} onChange={(v) => setDraft((d) => ({ ...d, total: v }))} error={errors.total ? t(errors.total) : undefined} testID="sales-manure-total" />
      <NumberField label={t('sales.sell.quantity')} value={draft.quantity} onChange={(v) => setDraft((d) => ({ ...d, quantity: v }))} decimals={2} optional error={errors.quantity ? t(errors.quantity) : undefined} testID="sales-manure-quantity" />
      <PaidFields paid={draft.paid} onChange={(paid) => setDraft((d) => ({ ...d, paid }))} errors={errors} today={today} testID="sales-manure" />
      <TextField label={t('sales.sell.notes')} value={draft.notes} onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))} optional testID="sales-manure-notes" />
    </FormFrame>
  );
}

/* ------------------------------------------------------------------ stock item */

export function StockSheet({ visible, onClose, onSaved }: FormProps) {
  const { t } = useLocale();
  const format = useFormat();
  const offline = useOffline();
  const today = todayIso();
  const post = useSellPost(visible);
  const [draft, setDraft] = useState(() => emptyStock(today));
  const [errors, setErrors] = useState<SellErrors>({});
  const [pickItem, setPickItem] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setDraft(emptyStock(todayIso()));
    setErrors({});
    setPickItem(false);
  }, [visible]);

  const total = stockTotal(draft);
  const submit = () => {
    const found = validateStock(draft, today);
    setErrors(found);
    if (hasErrors(found)) return post.setFormError(t('sales.fixErrors'));
    void post.send('/sales/inventory', buildStockBody(draft), onSaved);
  };

  return (
    <>
      <FormFrame visible={visible} title={t('sales.sell.stock')} onClose={onClose} submitting={post.submitting} error={post.formError} offline={offline} onSubmit={submit} testID="sales-stock">
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('sales.sell.itemKind')} required />
          <ChipGroup accessibilityLabel={t('sales.sell.itemKind')}>
            {ITEM_KINDS.map((k) => (
              <Chip
                key={k}
                label={t(ITEM_KIND_KEY[k])}
                selected={draft.kind === k}
                onPress={() => setDraft((d) => (d.kind === k ? d : { ...d, kind: k, itemId: null, itemName: '', unit: '', costPrice: null }))}
                testID={`sales-stock-kind-${k}`}
              />
            ))}
          </ChipGroup>
        </View>
        <SelectRow label={`${t('sales.sell.item')} *`} value={draft.itemName || null} placeholder={t('sales.sell.pickItem')} error={errors.item ? t(errors.item) : undefined} onPress={() => setPickItem(true)} testID="sales-stock-item" />
        <NumberField label={`${t('sales.sell.quantity')}${draft.unit ? ` (${draft.unit})` : ''} *`} value={draft.quantity} onChange={(v) => setDraft((d) => ({ ...d, quantity: v }))} decimals={3} error={errors.quantity ? t(errors.quantity) : undefined} testID="sales-stock-quantity" />
        <TakaField
          label={`${draft.unit ? t('sales.sell.perUnit', { unit: draft.unit }) : t('sales.sell.unitPrice')} *`}
          value={draft.unitPrice}
          onChange={(v) => setDraft((d) => ({ ...d, unitPrice: v }))}
          step={1}
          hint={draft.costPrice !== null && draft.costPrice > 0 ? t('sales.sell.costHint', { price: rateText(format.moneySafe, draft.costPrice) }) : undefined}
          error={errors.unitPrice ? t(errors.unitPrice) : undefined}
          testID="sales-stock-price"
        />
        <TakaField label={t('sales.sell.discount')} value={draft.discount} onChange={(v) => setDraft((d) => ({ ...d, discount: v }))} step={10} optional error={errors.discount ? t(errors.discount) : undefined} testID="sales-stock-discount" />
        <InfoLine label={t('sales.sell.total')} value={format.moneySafe(total)} strong testID="sales-stock-total" />
        <PaidFields paid={draft.paid} onChange={(paid) => setDraft((d) => ({ ...d, paid }))} errors={errors} today={today} testID="sales-stock" />
        <TextField label={t('sales.sell.notes')} value={draft.notes} onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))} optional testID="sales-stock-notes" />
      </FormFrame>
      <ItemPickerSheet
        visible={pickItem}
        kind={draft.kind}
        onSelect={(item) => {
          setDraft((d) => ({ ...d, itemId: item.id, itemName: item.name, unit: item.unit, costPrice: item.cost }));
          setErrors((e) => ({ ...e, item: undefined }));
          setPickItem(false);
        }}
        onClose={() => setPickItem(false)}
      />
    </>
  );
}

/* ------------------------------------------------------------------ animal */

export function AnimalSheet({ visible, onClose, onSaved }: FormProps) {
  const { t } = useLocale();
  const offline = useOffline();
  const today = todayIso();
  const post = useSellPost(visible);
  const [draft, setDraft] = useState(() => emptyAnimal(today));
  const [errors, setErrors] = useState<SellErrors>({});
  const [pickAnimal, setPickAnimal] = useState(false);
  const [pickBuyer, setPickBuyer] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setDraft(emptyAnimal(todayIso()));
    setErrors({});
    setPickAnimal(false);
    setPickBuyer(false);
  }, [visible]);

  const submit = () => {
    const found = validateAnimal(draft, today);
    setErrors(found);
    if (hasErrors(found)) return post.setFormError(t('sales.fixErrors'));
    void post.send(animalPath(draft), buildAnimalBody(draft), onSaved);
  };

  return (
    <>
      <FormFrame visible={visible} title={t('sales.sell.animal')} onClose={onClose} submitting={post.submitting} error={post.formError} offline={offline} onSubmit={submit} testID="sales-animal">
        <SelectRow label={`${t('sales.sell.animalLabel')} *`} value={draft.cattleLabel || null} placeholder={t('sales.sell.pickAnimal')} error={errors.animal ? t(errors.animal) : undefined} onPress={() => setPickAnimal(true)} testID="sales-animal-pick" />
        <TakaField label={`${t('sales.sell.salePrice')} *`} value={draft.price} onChange={(v) => setDraft((d) => ({ ...d, price: v }))} step={1000} error={errors.price ? t(errors.price) : undefined} testID="sales-animal-price" />
        <SelectRow label={t('sales.sell.buyer')} value={draft.buyerName || null} placeholder={t('sales.sell.pickBuyer')} onPress={() => setPickBuyer(true)} testID="sales-animal-buyer" />
        <PaidFields paid={draft.paid} onChange={(paid) => setDraft((d) => ({ ...d, paid }))} errors={errors} today={today} testID="sales-animal" />
      </FormFrame>
      <BuyerPickerSheet
        visible={pickBuyer}
        selectedId={draft.buyerId}
        allowWalkIn
        allowCreate={false}
        onSelect={(b) => setDraft((d) => ({ ...d, buyerId: b?.id ?? null, buyerName: b?.name ?? '' }))}
        onClose={() => setPickBuyer(false)}
        testID="sales-animal-buyer-sheet"
      />
      <AnimalPickerModal
        visible={pickAnimal}
        mode="single"
        title={t('sales.sell.pickAnimal')}
        onClose={() => setPickAnimal(false)}
        onConfirm={(selected) => {
          const cow = selected[0];
          if (cow) {
            setDraft((d) => ({ ...d, cattleId: cow.id, cattleLabel: cow.name ? `${cow.tagNumber} · ${cow.name}` : cow.tagNumber }));
            setErrors((e) => ({ ...e, animal: undefined }));
          }
          setPickAnimal(false);
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------------ milk dispatch */

export function MilkSheet({ visible, onClose, onSaved }: FormProps) {
  const { t } = useLocale();
  const format = useFormat();
  const offline = useOffline();
  const today = todayIso();
  const post = useSellPost(visible);
  const [draft, setDraft] = useState(() => emptyMilk(today));
  const [errors, setErrors] = useState<SellErrors>({});
  const [pickBuyer, setPickBuyer] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setDraft(emptyMilk(todayIso()));
    setErrors({});
    setPickBuyer(false);
  }, [visible]);

  const submit = () => {
    const found = validateMilk(draft, today);
    setErrors(found);
    if (hasErrors(found)) return post.setFormError(t('sales.fixErrors'));
    void post.send('/milk/dispatch', buildMilkBody(draft), onSaved);
  };

  return (
    <>
      <FormFrame visible={visible} title={t('sales.sell.milk')} onClose={onClose} submitting={post.submitting} error={post.formError} offline={offline} onSubmit={submit} testID="sales-milk">
        <SelectRow label={`${t('sales.sell.buyer')} *`} value={draft.buyerName || null} placeholder={t('sales.sell.pickBuyer')} error={errors.buyer ? t(errors.buyer) : undefined} onPress={() => setPickBuyer(true)} testID="sales-milk-buyer" />
        <NumberField label={`${t('sales.sell.litres')} *`} value={draft.litres} onChange={(v) => setDraft((d) => ({ ...d, litres: v }))} decimals={2} error={errors.litres ? t(errors.litres) : undefined} testID="sales-milk-litres" />
        <NumberField label={t('sales.sell.litresReceived')} value={draft.litresReceived} onChange={(v) => setDraft((d) => ({ ...d, litresReceived: v }))} decimals={2} optional error={errors.litresReceived ? t(errors.litresReceived) : undefined} testID="sales-milk-litres-received" />
        <TakaField
          label={`${t('sales.sell.pricePerLitre')} *`}
          value={draft.rate}
          onChange={(v) => setDraft((d) => ({ ...d, rate: v }))}
          step={1}
          hint={draft.buyerRate !== null && draft.rate !== draft.buyerRate ? t('sales.sell.buyerRate', { price: rateText(format.moneySafe, draft.buyerRate) }) : undefined}
          error={errors.rate ? t(errors.rate) : undefined}
          testID="sales-milk-rate"
        />
        <InfoLine label={t('sales.sell.total')} value={format.moneySafe(milkTotal(draft))} strong testID="sales-milk-total" />
        <PaidFields paid={draft.paid} onChange={(paid) => setDraft((d) => ({ ...d, paid }))} errors={errors} today={today} testID="sales-milk" />
        <TextField label={t('sales.receipt.driver')} value={draft.driver} onChangeText={(v) => setDraft((d) => ({ ...d, driver: v }))} optional testID="sales-milk-driver" />
        <TextField label={t('sales.sell.notes')} value={draft.notes} onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))} optional testID="sales-milk-notes" />
      </FormFrame>
      <BuyerPickerSheet
        visible={pickBuyer}
        selectedId={draft.buyerId}
        allowWalkIn={false}
        allowCreate
        onSelect={(b) => {
          if (!b) return;
          const rate = b.rate !== null && b.rate > 0 ? b.rate : null;
          setDraft((d) => ({ ...d, buyerId: b.id, buyerName: b.name, rate, buyerRate: rate }));
          setErrors((e) => ({ ...e, buyer: undefined, rate: undefined }));
        }}
        onClose={() => setPickBuyer(false)}
        testID="sales-milk-buyer-sheet"
      />
    </>
  );
}

/* ------------------------------------------------------------------ other income */

export function IncomeSheet({ visible, onClose, onSaved }: FormProps) {
  const { t } = useLocale();
  const offline = useOffline();
  const today = todayIso();
  const post = useSellPost(visible);
  const [draft, setDraft] = useState(() => emptyIncome(today));
  const [errors, setErrors] = useState<SellErrors>({});
  const [pickCategory, setPickCategory] = useState(false);
  const categories = useOptions('/finance/income/categories', NO_QUERY, parseCategoryOptions, visible);
  useEffect(() => {
    if (!visible) return;
    setDraft(emptyIncome(todayIso()));
    setErrors({});
    setPickCategory(false);
  }, [visible]);

  const submit = () => {
    const found = validateIncome(draft, today);
    setErrors(found);
    if (hasErrors(found)) return post.setFormError(t('sales.fixErrors'));
    void post.send('/finance/income', buildIncomeBody(draft), onSaved);
  };

  return (
    <>
      <FormFrame visible={visible} title={t('sales.sell.income')} onClose={onClose} submitting={post.submitting} error={post.formError} offline={offline} onSubmit={submit} testID="sales-income">
        <SelectRow label={`${t('sales.sell.category')} *`} value={draft.categoryName || null} placeholder={t('sales.sell.pickCategory')} error={errors.category ? t(errors.category) : undefined} onPress={() => setPickCategory(true)} testID="sales-income-category" />
        <TakaField label={`${t('sales.sell.amount')} *`} value={draft.amount} onChange={(v) => setDraft((d) => ({ ...d, amount: v }))} error={errors.amount ? t(errors.amount) : undefined} testID="sales-income-amount" />
        <DateField
          label={t('sales.sell.date')}
          required
          value={draft.date}
          onChange={(v) => setDraft((d) => ({ ...d, date: v }))}
          quick={[
            { label: t('tasks.create.dueToday'), value: today },
            { label: t('purchasing.date.yesterday'), value: addDays(today, -1) },
          ]}
          maxDate={today}
          error={errors.date ? t(errors.date) : undefined}
          testID="sales-income-date"
        />
        <TextField label={t('sales.sell.description')} value={draft.description} onChangeText={(v) => setDraft((d) => ({ ...d, description: v }))} optional testID="sales-income-description" />
      </FormFrame>
      <ListPickerSheet
        visible={pickCategory}
        title={!categories.loading && categories.items.length === 0 ? t('sales.sell.noCategories') : t('sales.sell.pickCategory')}
        loading={categories.loading}
        items={categories.items.map((c) => ({ id: c.id, label: c.name }))}
        noneLabel={null}
        onSelect={(id) => {
          const hit = categories.items.find((c) => c.id === id);
          setDraft((d) => ({ ...d, categoryId: id, categoryName: hit?.name ?? '' }));
          setErrors((e) => ({ ...e, category: undefined }));
        }}
        onClose={() => setPickCategory(false)}
        testID="sales-income-category-sheet"
      />
    </>
  );
}

/* ------------------------------------------------------------------ chooser + flow */

/** The "New sale" entry: pick a type, then its form. Only the types this account may record are offered. */
export function SellFlow({ visible, onClose, onSaved }: FormProps) {
  const { t } = useLocale();
  const { tokens, colors } = useTheme();
  const { permissions } = useAuth();
  const [kind, setKind] = useState<SellKind | null>(null);
  const kinds = sellKindsFor((permission) => can(permissions, permission as Parameters<typeof can>[1]));

  useEffect(() => {
    if (!visible) setKind(null);
  }, [visible]);

  const done = () => {
    setKind(null);
    onSaved();
  };
  const back = () => setKind(null);

  return (
    <>
      <PurchasingSheetFrame visible={visible && kind === null} title={t('sales.sell.title')} onClose={onClose} noCancel testID="sales-sell-chooser">
        <View style={{ gap: tokens.spacing.xs }}>
          {SELL_KINDS.filter((k) => kinds.includes(k.key)).map((k) => (
            <PressableSurface
              key={k.key}
              accessibilityRole="button"
              accessibilityLabel={`${t(k.labelKey)}, ${t(k.hintKey)}`}
              pressedStyle="overlay"
              onPress={() => setKind(k.key)}
              testID={`sales-sell-${k.key}`}
              style={{ minHeight: tokens.touchTarget.min, gap: 2, padding: tokens.spacing.sm, borderRadius: tokens.radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
            >
              <Text role="label" weight="semibold" color="foreground">
                {t(k.labelKey)}
              </Text>
              <Text role="caption" color="mutedForeground">
                {t(k.hintKey)}
              </Text>
            </PressableSurface>
          ))}
        </View>
      </PurchasingSheetFrame>
      <MilkSheet visible={visible && kind === 'milk'} onClose={back} onSaved={done} />
      <ManureSheet visible={visible && kind === 'manure'} onClose={back} onSaved={done} />
      <StockSheet visible={visible && kind === 'stock'} onClose={back} onSaved={done} />
      <AnimalSheet visible={visible && kind === 'animal'} onClose={back} onSaved={done} />
      <IncomeSheet visible={visible && kind === 'income'} onClose={back} onSaved={done} />
    </>
  );
}
