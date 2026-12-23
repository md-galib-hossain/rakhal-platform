/**
 * Record expense sheet (T-20261221-galib-02): category, description, amount, date, paid now or on credit (a credit
 * expense needs a supplier and may carry a due date), optional supplier and notes. `POST /purchasing/expenses` with an
 * `Idempotency-Key` made when the sheet opens. Offers `OTHER` (the web list stops at five values: finding W2). BREEDING
 * and HEALTH are posted by their own modules and are not offered. Online only (ADR-006 section 2). Pinned footer.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../components/forms/Chip.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { NumberField } from '../inventory/NumberField.tsx';
import { SelectRow } from '../inventory/InventoryPickers.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { DateField, SupplierPickerSheet } from './Pickers.tsx';
import { FieldHeader, PurchasingSheetFrame } from './PurchasingSheetFrame.tsx';
import {
  EXPENSE_CATEGORY_KEY,
  FORM_EXPENSE_CATEGORIES,
  addDays,
  buildExpenseBody,
  emptyExpense,
  messageOf,
  newIdempotencyKey,
  validateExpense,
  type ExpenseDraft,
  type ExpenseErrors,
} from './purchasing-model.ts';

export interface RecordExpenseSheetProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function RecordExpenseSheet({ visible, onClose, onSaved }: RecordExpenseSheetProps) {
  const { t } = useLocale();
  const { client } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [draft, setDraft] = useState<ExpenseDraft>(() => emptyExpense(todayIso()));
  const [errors, setErrors] = useState<ExpenseErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const guard = useRef(false);
  const key = useRef('');

  useEffect(() => {
    if (!visible) return;
    setDraft(emptyExpense(todayIso()));
    setErrors({});
    setFormError(null);
    setSubmitting(false);
    guard.current = false;
    key.current = newIdempotencyKey();
  }, [visible]);

  const set = <K extends keyof ExpenseDraft>(k: K, v: ExpenseDraft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const today = todayIso();

  const submit = async () => {
    if (guard.current) return;
    const found = validateExpense(draft, today);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError(t('purchasing.fixErrors'));
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      await client.post('/purchasing/expenses', buildExpenseBody(draft), { headers: { 'Idempotency-Key': key.current } });
      toast.show({ message: t('purchasing.expense.saved'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch (error) {
      setFormError(messageOf(error) || t('purchasing.expense.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PurchasingSheetFrame
        visible={visible}
        title={t('purchasing.expense.recordTitle')}
        onClose={onClose}
        busy={submitting}
        error={formError}
        notice={offline ? t('purchasing.offlineNote') : null}
        testID="purchasing-expense-form"
        actions={[
          {
            label: t('purchasing.expense.save'),
            onPress: () => void submit(),
            loading: submitting,
            disabled: offline,
            testID: 'purchasing-expense-save',
          },
        ]}
      >
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('purchasing.expense.category')} required />
          <ChipGroup accessibilityLabel={t('purchasing.expense.category')}>
            {FORM_EXPENSE_CATEGORIES.map((c) => (
              <Chip
                key={c}
                label={t(EXPENSE_CATEGORY_KEY[c])}
                selected={draft.category === c}
                onPress={() => set('category', c)}
                testID={`purchasing-expense-cat-${c}`}
              />
            ))}
          </ChipGroup>
        </View>
        <TextField
          label={`${t('purchasing.expense.description')} *`}
          value={draft.description}
          onChangeText={(v) => set('description', v)}
          error={errors.description ? t(errors.description) : undefined}
          maxLength={200}
          testID="purchasing-expense-description"
        />
        <NumberField
          label={`${t('purchasing.expense.amount')} *`}
          value={draft.amount}
          onChange={(v) => set('amount', v)}
          decimals={2}
          error={errors.amount ? t(errors.amount) : undefined}
          testID="purchasing-expense-amount"
        />
        <DateField
          label={t('purchasing.expense.date')}
          required
          value={draft.date}
          onChange={(v) => set('date', v)}
          quick={[
            { label: t('tasks.create.dueToday'), value: today },
            { label: t('purchasing.date.yesterday'), value: addDays(today, -1) },
          ]}
          maxDate={today}
          error={errors.date ? t(errors.date) : undefined}
          testID="purchasing-expense-date"
        />
        <View style={{ gap: 6 }}>
          <FieldHeader label={t('purchasing.expense.payment')} required />
          <ChipGroup accessibilityLabel={t('purchasing.expense.payment')}>
            <Chip label={t('purchasing.expense.paidNow')} selected={draft.paidNow} onPress={() => set('paidNow', true)} testID="purchasing-expense-paid-now" />
            <Chip label={t('purchasing.expense.onCredit')} selected={!draft.paidNow} onPress={() => set('paidNow', false)} testID="purchasing-expense-credit" />
          </ChipGroup>
        </View>
        <SelectRow
          label={draft.paidNow ? `${t('purchasing.supplier.label')} (${t('field.optional')})` : `${t('purchasing.supplier.label')} *`}
          value={draft.supplierName || null}
          placeholder={t('purchasing.supplier.pick')}
          error={errors.supplier ? t(errors.supplier) : undefined}
          onPress={() => setSupplierOpen(true)}
          testID="purchasing-expense-supplier"
        />
        {draft.paidNow ? null : (
          <DateField
            label={t('purchasing.record.dueDate')}
            value={draft.dueDate}
            onChange={(v) => set('dueDate', v)}
            quick={[
              { label: t('purchasing.date.none'), value: '' },
              { label: t('purchasing.date.in7'), value: addDays(today, 7) },
              { label: t('purchasing.date.in30'), value: addDays(today, 30) },
            ]}
            minDate={draft.date}
            error={errors.dueDate ? t(errors.dueDate) : undefined}
            testID="purchasing-expense-due"
          />
        )}
        <TextField label={t('purchasing.notes')} value={draft.notes} onChangeText={(v) => set('notes', v)} optional multiline testID="purchasing-expense-notes" />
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
    </>
  );
}
