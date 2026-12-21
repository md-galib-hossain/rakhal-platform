/**
 * Supplier sheets (T-20261221-galib-02). `SupplierFormSheet` creates or edits a supplier through the settings routes
 * (`POST` / `PATCH /settings/suppliers`, needs `settings.update`: owner and manager) and can deactivate or reactivate it
 * (`deleted_at`, a soft delete the purchases keep pointing at). `SupplierDetailSheet` shows the balance and the last
 * purchases of one supplier (`GET /purchasing/purchases?supplierId=`) with a Record purchase shortcut. Pinned footers.
 */
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { Button } from '../components/actions/Button.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { todayIso } from '../cattle/cattle-detail-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useSync } from '../offline/SyncProvider.tsx';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { InfoLine, PurchasingSheetFrame } from './PurchasingSheetFrame.tsx';
import {
  EMPTY_SUPPLIER,
  PAY_DISPLAY_KEY,
  PAY_TONE,
  buildSupplierBody,
  dayOf,
  messageOf,
  parsePage,
  parsePurchaseRow,
  parseDay,
  payDisplay,
  supplierDraftFromRaw,
  validateSupplier,
  type PurchaseRow,
  type SupplierDraft,
  type SupplierErrors,
  type SupplierRow,
} from './purchasing-model.ts';

function rawSupplierList(data: unknown): unknown[] {
  const list = (data as { suppliers?: unknown } | null)?.suppliers;
  return Array.isArray(list) ? list : [];
}

export interface SupplierFormSheetProps {
  visible: boolean;
  mode: 'create' | 'edit';
  /** Edit: the supplier to load into the form. */
  supplierId?: string;
  onClose: () => void;
  /** `created` is set after a create (so a picker can select it at once). */
  onSaved: (created?: { id: string; name: string }) => void;
}

export function SupplierFormSheet({ visible, mode, supplierId, onClose, onSaved }: SupplierFormSheetProps) {
  const { t } = useLocale();
  const { client } = useAuth();
  const sync = useSync();
  const toast = useToast();
  const offline = sync.snapshot.state === 'offline';
  const [draft, setDraft] = useState<SupplierDraft>(EMPTY_SUPPLIER);
  const [errors, setErrors] = useState<SupplierErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [inactive, setInactive] = useState(false);
  const guard = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setDraft(EMPTY_SUPPLIER);
    setErrors({});
    setFormError(null);
    setInactive(false);
    guard.current = false;
    if (mode !== 'edit' || !supplierId) return;
    let active = true;
    setLoading(true);
    client
      .get<unknown>('/settings/suppliers')
      .then((res) => {
        if (!active) return;
        const raw = rawSupplierList(res.data).find((s) => (s as { id?: string }).id === supplierId);
        if (raw) setDraft(supplierDraftFromRaw(raw));
        else setFormError(t('purchasing.loadFailed'));
      })
      .catch(() => {
        if (active) setFormError(t('purchasing.loadFailed'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, mode, supplierId, client, t]);

  const set = <K extends keyof SupplierDraft>(key: K, value: SupplierDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = async () => {
    if (guard.current) return;
    const found = validateSupplier(draft);
    setErrors(found);
    if (found.name || found.phone) {
      setFormError(t('purchasing.fixErrors'));
      return;
    }
    guard.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      if (mode === 'create') {
        const res = await client.post<{ id?: string; name?: string }>('/settings/suppliers', buildSupplierBody(draft));
        const id = res.data?.id;
        toast.show({ message: t('purchasing.supplier.created'), tone: 'success', bottomOffset: 90 });
        onSaved(typeof id === 'string' ? { id, name: res.data?.name ?? draft.name.trim() } : undefined);
      } else {
        await client.patch(`/settings/suppliers/${supplierId}`, buildSupplierBody(draft));
        toast.show({ message: t('purchasing.supplier.updated'), tone: 'success', bottomOffset: 90 });
        onSaved();
      }
    } catch (error) {
      setFormError(messageOf(error) || t('purchasing.supplier.failed'));
      guard.current = false;
    } finally {
      setSubmitting(false);
    }
  };

  const deactivate = async () => {
    setSubmitting(true);
    try {
      await client.patch(`/settings/suppliers/${supplierId}`, { deleted_at: new Date().toISOString() });
      setInactive(true);
      setConfirmOff(false);
      toast.show({ message: t('purchasing.supplier.deactivated'), tone: 'success', bottomOffset: 90 });
      onSaved();
    } catch (error) {
      setConfirmOff(false);
      setFormError(messageOf(error) || t('purchasing.supplier.failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PurchasingSheetFrame
        visible={visible}
        title={t(mode === 'create' ? 'purchasing.supplier.addTitle' : 'purchasing.supplier.editTitle')}
        onClose={onClose}
        busy={submitting}
        error={formError}
        notice={offline ? t('purchasing.offlineNote') : null}
        testID="purchasing-supplier-form"
        actions={[
          {
            label: t('purchasing.supplier.save'),
            onPress: () => void submit(),
            loading: submitting,
            disabled: offline || loading || inactive,
            testID: 'purchasing-supplier-form-save',
          },
        ]}
      >
        {loading ? <ActivityIndicator accessibilityLabel={t('inventory.loading')} /> : null}
        <TextField
          label={`${t('purchasing.supplier.name')} *`}
          value={draft.name}
          onChangeText={(v) => set('name', v)}
          error={errors.name ? t(errors.name) : undefined}
          maxLength={120}
          testID="purchasing-supplier-name"
        />
        <TextField
          label={t('purchasing.supplier.phone')}
          value={draft.phone}
          onChangeText={(v) => set('phone', v)}
          keyboardType="phone-pad"
          optional
          error={errors.phone ? t(errors.phone) : undefined}
          testID="purchasing-supplier-phone"
        />
        <TextField label={t('purchasing.supplier.contact')} value={draft.contact} onChangeText={(v) => set('contact', v)} optional testID="purchasing-supplier-contact" />
        <TextField label={t('purchasing.supplier.category')} value={draft.category} onChangeText={(v) => set('category', v)} optional testID="purchasing-supplier-category" />
        <TextField label={t('purchasing.notes')} value={draft.notes} onChangeText={(v) => set('notes', v)} optional multiline testID="purchasing-supplier-notes" />
        {mode === 'edit' && !loading ? (
          <Button
            label={t('purchasing.supplier.deactivate')}
            variant="secondary"
            size="md"
            disabled={offline || submitting || inactive}
            onPress={() => setConfirmOff(true)}
            testID="purchasing-supplier-deactivate"
          />
        ) : null}
      </PurchasingSheetFrame>
      <ConfirmSheet
        visible={confirmOff}
        title={t('purchasing.supplier.deactivateTitle')}
        message={t('purchasing.supplier.deactivateMessage')}
        confirmLabel={t('purchasing.supplier.deactivate')}
        tone="destructive"
        loading={submitting}
        onConfirm={() => void deactivate()}
        onCancel={() => setConfirmOff(false)}
      />
    </>
  );
}

export interface SupplierDetailSheetProps {
  supplier: SupplierRow | null;
  onClose: () => void;
  onRecordPurchase: (supplier: SupplierRow) => void;
  onChanged: () => void;
}

export function SupplierDetailSheet({ supplier, onClose, onRecordPurchase, onChanged }: SupplierDetailSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const [recent, setRecent] = useState<PurchaseRow[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editing, setEditing] = useState(false);
  const id = supplier?.id ?? null;
  const canCreate = can(permissions, 'purchasing.create');
  const canEdit = can(permissions, 'settings.update');
  const today = todayIso();

  useEffect(() => {
    if (!id) return;
    let active = true;
    setStatus('loading');
    setRecent([]);
    client
      .get<unknown>('/purchasing/purchases', { query: { supplierId: id, limit: 5, sortOrder: 'desc' } })
      .then((res) => {
        if (!active) return;
        setRecent(parsePage(res.data, res.meta, parsePurchaseRow).items);
        setStatus('ready');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [id, client]);

  if (!supplier) return null;
  const last = supplier.lastPurchaseAt ? parseDay(dayOf(supplier.lastPurchaseAt)) : null;

  return (
    <>
      <PurchasingSheetFrame
        visible
        title={supplier.name}
        subtitle={supplier.phone ?? undefined}
        onClose={onClose}
        noCancel
        testID="purchasing-supplier-detail"
        actions={[
          ...(canEdit
            ? [{ label: t('purchasing.supplier.edit'), onPress: () => setEditing(true), variant: 'secondary' as const, testID: 'purchasing-supplier-edit' }]
            : []),
          ...(canCreate
            ? [{ label: t('purchasing.record.title'), onPress: () => onRecordPurchase(supplier), testID: 'purchasing-supplier-record' }]
            : []),
        ]}
      >
        <View style={{ gap: tokens.spacing.xs }}>
          <InfoLine
            label={t('purchasing.supplier.owedToThem')}
            value={format.moneySafe(supplier.payable)}
            strong
            tone={supplier.payable > 0 ? 'destructiveText' : 'foreground'}
            testID="purchasing-supplier-detail-owed"
          />
          <InfoLine label={t('purchasing.supplier.totalPurchases')} value={format.moneySafe(supplier.totalPurchases)} />
          <InfoLine label={t('purchasing.supplier.lastPurchase')} value={last ? format.dateSafe(last) : t('purchasing.supplier.never')} />
        </View>
        <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
          {t('purchasing.supplier.recent')}
        </Text>
        {status === 'loading' ? (
          <ActivityIndicator accessibilityLabel={t('inventory.loading')} />
        ) : status === 'error' ? (
          <Text role="label" color="destructiveText">
            {t('purchasing.loadFailed')}
          </Text>
        ) : recent.length === 0 ? (
          <Text role="label" color="mutedForeground" testID="purchasing-supplier-detail-empty">
            {t('purchasing.supplier.noPurchases')}
          </Text>
        ) : (
          recent.map((p) => {
            const display = payDisplay({ voided: p.voided, paid: p.paid, outstanding: p.outstanding, dueDate: p.dueDate }, today);
            const day = parseDay(p.date);
            return (
              <View
                key={p.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: tokens.spacing.sm,
                  padding: tokens.spacing.sm,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text role="label" weight="semibold" color="foreground">
                    {p.number}
                  </Text>
                  <Text role="caption" color="mutedForeground">
                    {`${day ? format.dateSafe(day) : p.date} · ${format.moneySafe(p.total)}`}
                  </Text>
                </View>
                <StatusBadge tone={PAY_TONE[display]} label={t(PAY_DISPLAY_KEY[display])} />
              </View>
            );
          })
        )}
      </PurchasingSheetFrame>
      <SupplierFormSheet
        visible={editing}
        mode="edit"
        supplierId={supplier.id}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }}
      />
    </>
  );
}
