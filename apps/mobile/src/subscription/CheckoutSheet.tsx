/**
 * Confirm a plan button (T-20261227-galib-01). Pay and renew go to bKash in the browser; the sheet then waits and
 * reads the INVOICE to learn the outcome (a subscription that was already usable, e.g. a trial, would look like
 * success even when the payment failed). Free activation asks for the farm's phone and address first. A cheaper plan
 * is only scheduled, never charged. Header and footer are fixed, the body scrolls (LESSONS 2026-12-16).
 */
import { ApiError } from '@rakhal/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { KeyboardScrollView } from '../components/internal/KeyboardRoom.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { newIdempotencyKey } from '../formulator/formulator-model.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing, touchTarget } from '../theme/tokens.ts';
import { parseCheckout, parseInvoice, parsePreview, priceFor, type Period, type Plan, type PlanAction, type Preview } from './subscription-model.ts';
import { useConsent, useFarmContact } from './useBilling.ts';

export interface Choice {
  plan: Plan;
  period: Period;
  action: Exclude<PlanAction, 'none'>;
  /** Paying now replaces another paid plan that still has time left. */
  replacesPlan: boolean;
}

export interface CheckoutSheetProps {
  choice: Choice;
  visible: boolean;
  onClose: () => void;
  /** The plan, the schedule or an invoice changed: read them again. */
  onChanged: () => void;
}

export function CheckoutSheet({ choice, visible, onClose, onChanged }: CheckoutSheetProps) {
  const { plan, period, action, replacesPlan } = choice;
  const { client } = useAuth();
  const { t } = useLocale();
  const { colors } = useTheme();
  const format = useFormat();
  const toast = useToast();

  const charges = action === 'pay' || action === 'renew';
  const activates = action === 'activate';
  const needsConsent = charges || activates;
  const consent = useConsent(visible && needsConsent);
  const contact = useFarmContact(visible && activates);
  const alreadyAccepted = consent.accepted.data === true;
  // Nobody accepts terms they could not be shown.
  const consentReady = alreadyAccepted || (consent.accepted.data === false && !!consent.documents.data);
  const consentFailed = consent.accepted.failed || (consent.accepted.data === false && consent.documents.failed);

  const [agreed, setAgreed] = useState(false);
  const [openDoc, setOpenDoc] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [coupon, setCoupon] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingInvoice, setPendingInvoice] = useState<string | null>(null);
  const [notYet, setNotYet] = useState(false);
  const guard = useRef(false);
  const checking = useRef(false);
  /** One key per attempt: reused when the request got no answer, replaced once the server has answered. */
  const key = useRef(newIdempotencyKey());

  const loadedContact = contact.data;
  useEffect(() => {
    if (!loadedContact) return;
    setPhone((v) => v || loadedContact.phone);
    setAddress((v) => v || loadedContact.address);
  }, [loadedContact]);

  /** A new attempt: whatever the last key stood for is left behind. */
  const startAgain = useCallback(() => {
    key.current = newIdempotencyKey();
    setPendingInvoice(null);
    setNotYet(false);
    setError(null);
  }, []);

  const finish = useCallback(
    (message: string) => {
      // The sheet stays mounted after closing; drop the watcher so it does not announce this payment again.
      setPendingInvoice(null);
      toast.show({ message, tone: 'success', bottomOffset: 90 });
      onChanged();
      onClose();
    },
    [toast, onChanged, onClose],
  );

  const check = useCallback(async () => {
    if (!pendingInvoice || checking.current) return;
    checking.current = true;
    try {
      const res = await client.get<unknown>(`/billing/invoices/${pendingInvoice}`);
      const status = parseInvoice(res.data)?.status;
      if (status === 'PAID') finish(t('billing.paid', { plan: plan.name }));
      else if (status === 'FAILED' || status === 'VOID') {
        setPendingInvoice(null);
        setError(t('billing.error.paymentFailed'));
        onChanged();
      } else setNotYet(true);
    } catch {
      setNotYet(true);
    } finally {
      checking.current = false;
    }
  }, [pendingInvoice, client, finish, t, plan.name, onChanged]);

  // Coming back from the bKash page reads the invoice without a tap.
  useEffect(() => {
    if (!pendingInvoice) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => sub.remove();
  }, [pendingInvoice, check]);

  async function applyCoupon() {
    const code = coupon.trim();
    if (!code) return;
    setCouponError(null);
    try {
      const res = await client.post<unknown>('/billing/checkout/preview', { planId: plan.id, billingPeriod: period, couponCode: code });
      const parsed = parsePreview(res.data);
      if (!parsed) throw new Error('bad payload');
      setPreview(parsed);
    } catch (e) {
      setPreview(null);
      setCouponError(e instanceof ApiError ? e.message : t('billing.error.network'));
    }
  }

  async function submit() {
    if (guard.current) return;
    setError(null);
    if (needsConsent && !alreadyAccepted && !agreed) return setError(t('billing.error.consent'));
    if (activates && (!phone.trim() || !address.trim())) return setError(t('billing.error.contact'));
    guard.current = true;
    setBusy(true);
    try {
      if (action === 'schedule') {
        await client.post('/billing/downgrade/schedule', { planId: plan.id, billingPeriod: period });
        finish(t('billing.scheduled', { plan: plan.name }));
        return;
      }
      if (!alreadyAccepted) await client.post('/legal/consent', {});
      if (activates) await client.patch('/billing/profile', { phone: phone.trim(), address: address.trim() });
      const code = coupon.trim();
      const res = await client.post<unknown>(
        '/billing/checkout',
        { planId: plan.id, billingPeriod: period, ...(charges && code ? { couponCode: code } : null) },
        { headers: { 'Idempotency-Key': key.current } },
      );
      const outcome = parseCheckout(res.data);
      if (!outcome) throw new Error('bad payload');
      // The first answer was lost: wait on that invoice instead of opening a second one.
      if (outcome.replayed && outcome.invoiceStatus === 'PENDING') {
        setPendingInvoice(outcome.invoiceId);
        setNotYet(true);
        return;
      }
      key.current = newIdempotencyKey();
      if (outcome.invoiceStatus === 'PAID') {
        finish(t('billing.paid', { plan: plan.name }));
        return;
      }
      if (!outcome.redirectUrl) {
        setError(t(outcome.gatewayReady ? 'billing.error.start' : 'billing.error.noGateway'));
        onChanged();
        return;
      }
      setPendingInvoice(outcome.invoiceId);
      setNotYet(false);
      await Linking.openURL(outcome.redirectUrl);
    } catch (e) {
      // A 5xx may come after the invoice was saved, so only a refusal retires the key.
      if (e instanceof ApiError && e.status < 500) key.current = newIdempotencyKey();
      setError(e instanceof ApiError ? e.message : t('billing.error.network'));
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }

  const total = preview?.total ?? priceFor(plan, period);
  const title = t(action === 'schedule' ? 'billing.sheet.scheduleTitle' : 'billing.sheet.title', { plan: plan.name });
  const primaryLabel = pendingInvoice
    ? t('billing.checkPayment')
    : action === 'schedule'
      ? t('billing.scheduleAction')
      : activates
        ? t('billing.activate')
        : t('billing.payBkash');

  const row = (label: string, value: string, strong = false) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: spacing.sm }}>
      <Text color={strong ? 'foreground' : 'mutedForeground'} role={strong ? 'title' : 'body'}>
        {label}
      </Text>
      <Text role={strong ? 'title' : 'body'}>{value}</Text>
    </View>
  );

  return (
    <SheetModal visible={visible} onRequestClose={onClose} dismissable={!busy} scrollable={false} testID="checkout-sheet">
      <View style={{ flexShrink: 1, gap: spacing.md }}>
        <SheetTitle>{title}</SheetTitle>
        {error ? (
          <Text role="label" color="destructiveText" accessibilityLiveRegion="polite" testID="checkout-error">
            {error}
          </Text>
        ) : null}

        <KeyboardScrollView
          style={{ flexShrink: 1, marginHorizontal: -spacing.xs }}
          contentContainerStyle={{ gap: spacing.md, padding: spacing.xs }}
          keyboardShouldPersistTaps="handled"
        >
          {pendingInvoice ? (
            <View style={{ gap: spacing.sm }} testID="checkout-waiting">
              <Text>{t('billing.waiting')}</Text>
              {notYet ? (
                <Text color="warningText" accessibilityLiveRegion="polite">
                  {t('billing.waitingNotYet')}
                </Text>
              ) : null}
              <Button label={t('billing.startAgain')} variant="ghost" size="md" onPress={startAgain} testID="checkout-start-again" />
            </View>
          ) : action === 'schedule' ? (
            <Text testID="checkout-schedule-note">{t('billing.scheduleNote', { plan: plan.name })}</Text>
          ) : (
            <>
              {charges ? (
                <View style={{ gap: spacing.xs }}>
                  {row(t(period === 'YEARLY' ? 'billing.yearlyPlan' : 'billing.monthlyPlan'), format.money(priceFor(plan, period)))}
                  {preview && preview.discount > 0 ? row(t('billing.discount'), `- ${format.money(preview.discount)}`) : null}
                  {preview && preview.tax > 0 ? row(t('billing.tax'), format.money(preview.tax)) : null}
                  {preview && preview.credit > 0 ? row(t('billing.credit'), `- ${format.money(preview.credit)}`) : null}
                  {row(t('billing.total'), format.money(total), true)}
                  {!preview ? (
                    <Text role="caption" color="mutedForeground">
                      {t('billing.creditNote')}
                    </Text>
                  ) : null}
                  <Text role="caption" color="mutedForeground">
                    {t(action === 'renew' ? 'billing.renewNote' : replacesPlan ? 'billing.replaceNote' : 'billing.startNote')}
                  </Text>
                </View>
              ) : null}

              {charges ? (
                <View style={{ gap: spacing.sm }}>
                  <TextField
                    label={t('billing.coupon')}
                    optional
                    value={coupon}
                    onChangeText={(v) => {
                      setCoupon(v);
                      key.current = newIdempotencyKey();
                      setPreview(null);
                      setCouponError(null);
                    }}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    error={couponError ?? undefined}
                    testID="checkout-coupon"
                  />
                  <Button
                    label={t('billing.applyCoupon')}
                    variant="secondary"
                    size="md"
                    disabled={!coupon.trim()}
                    onPress={() => void applyCoupon()}
                    testID="checkout-coupon-apply"
                  />
                </View>
              ) : null}

              {activates ? (
                <View style={{ gap: spacing.sm }}>
                  <Text color="mutedForeground">{t('billing.freeNote')}</Text>
                  {replacesPlan ? (
                    <Text color="warningText" testID="checkout-replace-note">
                      {t('billing.replaceNote')}
                    </Text>
                  ) : null}
                  <TextField label={t('billing.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" testID="checkout-phone" />
                  <TextField label={t('billing.address')} value={address} onChangeText={setAddress} testID="checkout-address" />
                </View>
              ) : null}

              {needsConsent && consentFailed ? (
                <View style={{ gap: spacing.xs }}>
                  <Text color="destructiveText">{t('billing.error.terms')}</Text>
                  <Button
                    label={t('common.retry')}
                    variant="secondary"
                    size="md"
                    onPress={() => {
                      consent.accepted.reload();
                      consent.documents.reload();
                    }}
                    testID="checkout-terms-retry"
                  />
                </View>
              ) : null}

              {consent.accepted.data === false && consent.documents.data ? (
                <View style={{ gap: spacing.sm }}>
                  {consent.documents.data.map((doc) => (
                    <View key={doc.id} style={{ gap: spacing.xs }}>
                      <Button
                        label={t('billing.readDocument', { title: doc.title })}
                        variant="ghost"
                        size="md"
                        onPress={() => setOpenDoc(openDoc === doc.id ? null : doc.id)}
                        testID={`checkout-document-${doc.id}`}
                      />
                      {openDoc === doc.id ? <Text role="caption">{doc.content}</Text> : null}
                    </View>
                  ))}
                  <PressableSurface
                    accessibilityRole="checkbox"
                    accessibilityLabel={t('billing.agree')}
                    accessibilityState={{ checked: agreed }}
                    pressedStyle="overlay"
                    onPress={() => setAgreed((v) => !v)}
                    testID="checkout-agree"
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: spacing.sm,
                      minHeight: touchTarget.min,
                      padding: spacing.sm,
                      borderRadius: radius.md,
                      borderWidth: 1,
                      borderColor: agreed ? colors.primaryEdge : colors.inputBorder,
                    }}
                  >
                    <View
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: radius.sm,
                        borderWidth: 1,
                        borderColor: agreed ? colors.primary : colors.inputBorder,
                        backgroundColor: agreed ? colors.primary : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {agreed ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
                    </View>
                    <Text style={{ flex: 1 }}>{t('billing.agree')}</Text>
                  </PressableSurface>
                </View>
              ) : null}
            </>
          )}
        </KeyboardScrollView>

        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <Button label={t('common.cancel')} variant="secondary" size="lg" grow disabled={busy} onPress={onClose} testID="checkout-cancel" />
          </View>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <Button
              label={primaryLabel}
              size="lg"
              grow
              loading={busy}
              disabled={needsConsent && !pendingInvoice && !consentReady}
              onPress={() => void (pendingInvoice ? check() : submit())}
              testID="checkout-submit"
            />
          </View>
        </View>
      </View>
    </SheetModal>
  );
}
