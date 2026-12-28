/**
 * Record purchase sheet (T-20261221-galib-02). Supplier, date, one or more item lines (feed, medicine or equipment; a
 * medicine line needs an expiry date, batch code optional), payment (paid in full / part now / on credit with a due
 * date) and notes. `POST /purchasing/purchases` is one atomic server call (document, lines, stock lots, journal,
 * payable) with an `Idempotency-Key` made when the sheet opens, so a retry never double-posts stock or money. A purchase
 * on credit or part-paid must name its supplier (it creates a debt). Online only (ADR-006 section 2). Pinned footer.
 */
import { useEffect, useRef, useState } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { SelectRow } from '../inventory/InventoryPickers.tsx';
import { NumberField } from '../inventory/NumberField.tsx';
import { isWeightOrLitre } from '../components/forms/Stepped.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { TakaField } from '../sales/sell/TakaField.tsx';
import { DateField, ItemPickerSheet, SupplierPickerSheet } from './Pickers.tsx';
import { FieldHeader, InfoLine, PurchasingSheetFrame } from './PurchasingSheetFrame.tsx';
import {
  ITEM_KINDS,
  ITEM_KIND_KEY,
  PAY_MODES,
  addDays,
  buildPurchaseBody,
  emptyLine,
  emptyPurchase,
  hasErrors,
  lineTotal,
  messageOf,
  newIdempotencyKey,
  purchaseOwed,
  purchaseTotal,
  validatePurchase,
  type ItemKind,
  type ItemOption,
  type LineDraft,
  type PurchaseDraft,
  type PurchaseErrors,
} from './purchasing-model.ts';

export interface RecordPurchaseSheetProps {
  visible: boolean;
  /** Prefill the supplier (opened from the supplier's own sheet). */
  initialSupplier?: { id: string; name: string } | null;
  onClose: () => void;
  onSaved: () => void;
}

export function RecordPurchaseSheet({ visible, initialSupplier = null, onClose, onSaved }: RecordPurchaseSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [draft, setDraft] = useState<PurchaseDraft>(() => emptyPurchase(todayIso()));
  const [errors, setErrors] = useState<PurchaseErrors>({ lines: {} });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [itemLine, setItemLine] = useState<string | null>(null);
  const guard = useRef(false);
  const key = useRef('');
  const strip = useRef<ScrollViewInstance>(null);
  const scrollToEnd = useRef(false);
  const [rowWidth, setRowWidth] = useState(0);
  const cardGap = tokens.spacing.sm;

  useEffect(() => {
    if (!visible) return;
    const fresh = emptyPurchase(todayIso());
    setDraft(initialSupplier ? { ...fresh, supplierId: initialSupplier.id, supplierName: initialSupplier.name } : fresh);
    setErrors({ lines: {} });
    setFormError(null);
    setSubmitting(false);
    setItemLine(null);
    guard.current = false;
    key.current = newIdempotencyKey();
  }, [visible, initialSupplier]);

  // One item fills the row; several show one card plus a peek of the next, so it is obvious the row scrolls sideways.
  const cardWidth = rowWidth === 0 ? 0 : draft.lines.length === 1 ? rowWidth : Math.round(rowWidth * 0.86);
  const today = todayIso();
  const total = purchaseTotal(draft);
  const owed = purchaseOwed(draft);

  const setLine = (lineKey: string, patch: Partial<LineDraft>) => {
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === lineKey ? { ...l, ...patch } : l)) }));
    setErrors((e) => ({ ...e, lines: Object.fromEntries(Object.entries(e.lines).filter(([k]) => k !== lineKey)) }));
  };

  const changeKind = (lineKey: string, kind: ItemKind) =>
    setLine(lineKey, { kind, itemId: null, itemName: '', unit: '', unitCost: null, expiryDate: '', batchCode: '' });

  const pickItem = (lineKey: string, item: ItemOption) =>
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((l) =>
        l.key === lineKey ? { ...l, itemId: item.id, itemName: item.name, unit: item.unit, unitCost: l.unitCost ?? item.cost } : l,
      ),
    }));

  const submit = async () => {
    if (guard.current) return;
    const found = validatePurchase(draft, today);
    setErrors(found);
    if (hasErrors(found)) {
      setFormError(found.form ? t(found.form) : t('purchasing.fixErrors'));
      // A card with a problem can be off-screen in the sideways row: bring the first one into view.
      const firstBad = draft.lines.findIndex((l) => found.lines[l.key]);
      if (firstBad >= 0) strip.current?.scrollTo({ x: firstBad * (cardWidth + cardGap), animated: true });
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post('/purchasing/purchases', buildPurchaseBody(draft), { headers: { 'Idempotency-Key': key.current } });
      toast.show({ message: t('purchasing.record.saved'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch (error) {
      setFormError(messageOf(error) || t('purchasing.record.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  const activeLine = draft.lines.find((l) => l.key === itemLine) ?? null;

  return (
    <>
      <PurchasingSheetFrame
        visible={visible}
        title={t('purchasing.record.title')}
        onClose={onClose}
        busy={submitting}
        error={formError}
        notice={offline ? t('purchasing.offlineNote') : null}
        testID="purchasing-record"
        actions={[
          {
            label: t('purchasing.record.save'),
            onPress: () => void submit(),
            loading: submitting,
            disabled: offline,
            testID: 'purchasing-record-save',
          },
        ]}
      >
        <SelectRow
          label={draft.payMode === 'FULL' ? `${t('purchasing.supplier.label')} (${t('field.optional')})` : `${t('purchasing.supplier.label')} *`}
          value={draft.supplierName || null}
          placeholder={t('purchasing.supplier.pick')}
          error={errors.supplier ? t(errors.supplier) : undefined}
          onPress={() => setSupplierOpen(true)}
          testID="purchasing-record-supplier"
        />
        <DateField
          label={t('purchasing.record.date')}
          required
          value={draft.date}
          onChange={(v) => {
            setDraft((d) => ({ ...d, date: v }));
            setErrors((e) => ({ ...e, date: undefined }));
          }}
          quick={[
            { label: t('tasks.create.dueToday'), value: today },
            { label: t('purchasing.date.yesterday'), value: addDays(today, -1) },
          ]}
          maxDate={today}
          error={errors.date ? t(errors.date) : undefined}
          testID="purchasing-record-date"
        />

        <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
          {`${t('purchasing.record.items')} (${format.numberSafe(draft.lines.length)})`}
        </Text>
        <Button
          label={t('purchasing.record.addItem')}
          leadingIcon="plus"
          variant="secondary"
          size="md"
          onPress={() => {
            scrollToEnd.current = true;
            setDraft((d) => ({ ...d, lines: [...d.lines, emptyLine()] }));
          }}
          testID="purchasing-record-add-line"
        />
        {/* One row, fixed height: more items add cards sideways instead of making the sheet taller. */}
        <ScrollView
          ref={strip}
          horizontal
          nestedScrollEnabled
          snapToInterval={cardWidth > 0 ? cardWidth + cardGap : undefined}
          snapToAlignment="start"
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          onLayout={(e) => setRowWidth(Math.round(e.nativeEvent.layout.width))}
          contentContainerStyle={{ gap: cardGap }}
          onContentSizeChange={() => {
            if (scrollToEnd.current) {
              scrollToEnd.current = false;
              strip.current?.scrollToEnd({ animated: true });
            }
          }}
          testID="purchasing-record-lines"
        >
          {draft.lines.map((line, index) => {
            const le = errors.lines[line.key] ?? {};
            return (
              <View
                key={line.key}
                testID={`purchasing-line-${index}`}
                style={{
                  width: cardWidth > 0 ? cardWidth : undefined,
                  gap: tokens.spacing.sm,
                  padding: tokens.spacing.sm,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
                  <Text role="label" color="primaryText" style={{ fontWeight: '800' }}>
                    {t('purchasing.record.itemNumber', { number: format.numberSafe(index + 1) })}
                  </Text>
                  {draft.lines.length > 1 ? (
                    <IconButton
                      icon="close"
                      accessibilityLabel={`${t('purchasing.record.removeItem')} ${index + 1}`}
                      variant="ghost"
                      size="md"
                      onPress={() => setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== line.key) }))}
                      testID={`purchasing-line-${index}-remove`}
                    />
                  ) : null}
                </View>
                <ChipGroup accessibilityLabel={t('purchasing.record.kind')}>
                  {ITEM_KINDS.map((k) => (
                    <Chip
                      key={k}
                      label={t(ITEM_KIND_KEY[k])}
                      selected={line.kind === k}
                      onPress={() => changeKind(line.key, k)}
                      testID={`purchasing-line-${index}-kind-${k}`}
                    />
                  ))}
                </ChipGroup>
                <SelectRow
                  label={`${t('purchasing.record.item')} *`}
                  value={line.itemName || null}
                  placeholder={t('purchasing.item.pick')}
                  error={le.item ? t(le.item) : undefined}
                  onPress={() => setItemLine(line.key)}
                  testID={`purchasing-line-${index}-item`}
                />
                <NumberField
                  label={`${t('purchasing.record.qty')} *`}
                  value={line.qty}
                  onChange={(v) => setLine(line.key, { qty: v })}
                  decimals={3}
                  unit={line.unit || undefined}
                  error={le.qty ? t(le.qty) : undefined}
                  testID={`purchasing-line-${index}-qty`}
                  stepper={isWeightOrLitre(line.unit)}
                />
                <TakaField
                  label={`${line.unit ? t('purchasing.record.pricePer', { unit: line.unit }) : t('purchasing.record.unitCost')} *`}
                  value={line.unitCost}
                  onChange={(v) => setLine(line.key, { unitCost: v })}
                  step={1}
                  error={le.cost ? t(le.cost) : undefined}
                  testID={`purchasing-line-${index}-cost`}
                />
                {line.kind === 'MEDICINE' ? (
                  <>
                    <DateField
                      label={t('purchasing.record.expiry')}
                      required
                      value={line.expiryDate}
                      onChange={(v) => setLine(line.key, { expiryDate: v })}
                      quick={[]}
                      minDate={draft.date}
                      error={le.expiry ? t(le.expiry) : undefined}
                      testID={`purchasing-line-${index}-expiry`}
                    />
                    <TextField
                      label={t('purchasing.record.batch')}
                      value={line.batchCode}
                      onChangeText={(v) => setLine(line.key, { batchCode: v })}
                      optional
                      testID={`purchasing-line-${index}-batch`}
                    />
                  </>
                ) : null}
                <View style={{ marginTop: 'auto' }}>
                  <InfoLine label={t('purchasing.record.lineTotal')} value={format.moneySafe(lineTotal(line))} strong />
                </View>
              </View>
            );
          })}
        </ScrollView>
        {draft.lines.length > 1 ? (
          <Text role="caption" color="mutedForeground">
            {t('purchasing.record.swipeHint')}
          </Text>
        ) : null}

        <View style={{ gap: 6 }}>
          <FieldHeader label={t('purchasing.record.payment')} required />
          <ChipGroup accessibilityLabel={t('purchasing.record.payment')}>
            {PAY_MODES.map((m) => (
              <Chip
                key={m.key}
                label={t(m.labelKey)}
                selected={draft.payMode === m.key}
                onPress={() => {
                  setDraft((d) => ({ ...d, payMode: m.key }));
                  setErrors((e) => ({ ...e, supplier: undefined, paid: undefined }));
                }}
                testID={`purchasing-record-mode-${m.key}`}
              />
            ))}
          </ChipGroup>
        </View>
        {draft.payMode === 'PART' ? (
          <TakaField
            label={`${t('purchasing.record.paidNow')} *`}
            value={draft.paidAmount}
            onChange={(v) => {
              setDraft((d) => ({ ...d, paidAmount: v }));
              setErrors((e) => ({ ...e, paid: undefined }));
            }}
            error={errors.paid ? t(errors.paid) : undefined}
            testID="purchasing-record-paid"
          />
        ) : null}
        {draft.payMode !== 'FULL' ? (
          <DateField
            label={t('purchasing.record.dueDate')}
            value={draft.dueDate}
            onChange={(v) => setDraft((d) => ({ ...d, dueDate: v }))}
            quick={[
              { label: t('purchasing.date.none'), value: '' },
              { label: t('purchasing.date.in7'), value: addDays(today, 7) },
              { label: t('purchasing.date.in30'), value: addDays(today, 30) },
            ]}
            minDate={draft.date}
            error={errors.dueDate ? t(errors.dueDate) : undefined}
            testID="purchasing-record-due"
          />
        ) : null}
        <TextField label={t('purchasing.notes')} value={draft.notes} onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))} optional multiline testID="purchasing-record-notes" />

        <View style={{ gap: tokens.spacing.xs }} testID="purchasing-record-totals">
          <InfoLine label={t('purchasing.record.total')} value={format.moneySafe(total)} strong testID="purchasing-record-total" />
          <InfoLine label={t('purchasing.record.owed')} value={format.moneySafe(owed)} tone={owed > 0 ? 'destructiveText' : 'foreground'} testID="purchasing-record-owed" />
        </View>
      </PurchasingSheetFrame>
      <SupplierPickerSheet
        visible={supplierOpen}
        selectedId={draft.supplierId}
        onClose={() => setSupplierOpen(false)}
        onSelect={(s) => {
          setDraft((d) => ({ ...d, supplierId: s.id, supplierName: s.name }));
          setErrors((e) => ({ ...e, supplier: undefined }));
        }}
        onClear={() => setDraft((d) => ({ ...d, supplierId: null, supplierName: '' }))}
      />
      <ItemPickerSheet
        visible={activeLine !== null}
        kind={activeLine?.kind ?? 'FEED'}
        onClose={() => setItemLine(null)}
        onSelect={(item) => {
          if (itemLine) pickItem(itemLine, item);
        }}
      />
    </>
  );
}
