/**
 * Close case (T4-S2, online only): recovered (`/close`) or the animal died (`/mortality`). Recording a death cannot be
 * undone, so its button is destructive and asks once more before anything is sent.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { InfoLine } from '../purchasing/PurchasingSheetFrame.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { Choice, FieldError, SymptomToggles, useOffline, useWriteError } from './action-common.tsx';
import { DEATH_CAUSES, DISPOSAL_METHODS, mortalityBody, readFee } from './case-actions-model.ts';
import { cowName, type CaseDetail } from './health-model.ts';

export interface CloseCaseSheetProps {
  visible: boolean;
  detail: CaseDetail;
  onClose: () => void;
  onChanged: () => void;
  /** The case is closed; the detail sheet goes too. */
  onClosed: (message: string) => void;
}

export function CloseCaseSheet({ visible, detail, onClose, onChanged, onClosed }: CloseCaseSheetProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { tokens, colors } = useTheme();
  const offline = useOffline();
  const writeError = useWriteError();
  const [outcome, setOutcome] = useState<'RECOVERED' | 'MORTALITY'>('RECOVERED');
  const [observation, setObservation] = useState('');
  const [cause, setCause] = useState<string | null>(null);
  const [vetSignOff, setVetSignOff] = useState('');
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [postMortem, setPostMortem] = useState<'yes' | 'no'>('no');
  const [disposalMethod, setDisposalMethod] = useState<string | null>(null);
  const [disposalCost, setDisposalCost] = useState('');
  const [disposalLocation, setDisposalLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [tried, setTried] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);

  useEffect(() => {
    if (!visible) return;
    setOutcome('RECOVERED');
    setObservation('');
    setCause(null);
    setVetSignOff('');
    setSymptoms([]);
    setPostMortem('no');
    setDisposalMethod(null);
    setDisposalCost('');
    setDisposalLocation('');
    setNotes('');
    setTried(false);
    setConfirming(false);
    setBusy(false);
    setError(null);
    saving.current = false;
  }, [visible, detail.id]);

  const died = outcome === 'MORTALITY';
  const cost = readFee(disposalCost);
  const name = cowName(detail.cow);

  const send = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    const base = `/health/cases/${encodeURIComponent(detail.id)}`;
    try {
      if (died) {
        await client.post(
          `${base}/mortality`,
          mortalityBody(
            {
              cause: cause ?? '',
              vetSignOff,
              symptoms,
              postMortem: postMortem === 'yes',
              disposalMethod,
              disposalCost: cost.amount,
              disposalLocation,
              notes,
            },
            Date.now(),
          ),
        );
      } else {
        const note = observation.trim();
        await client.post(`${base}/close`, { outcome: 'RECOVERED', ...(note ? { observation: note } : {}) });
      }
      onChanged();
      onClosed(t(died ? 'health.close.savedDeath' : 'health.close.savedRecovered', { name }));
    } catch (e) {
      saving.current = false;
      setConfirming(false);
      setError(writeError(e));
      setBusy(false);
      onChanged();
    }
  };

  const submit = () => {
    setTried(true);
    if (!died) {
      void send();
      return;
    }
    if (!cause || !notes.trim() || !cost.ok) return;
    setConfirming(true);
  };

  const summary = detail.summary;

  return (
    <>
      <HealthSheetFrame
        visible={visible}
        title={t('health.close.title')}
        onClose={onClose}
        busy={busy}
        error={error}
        notice={offline ? t('health.action.offline') : null}
        actions={[
          {
            label: t(died ? 'health.close.saveDeath' : 'health.close.saveRecovered'),
            onPress: submit,
            loading: busy && !died,
            disabled: offline,
            variant: died ? 'destructive' : 'primary',
            testID: 'health-close-save',
          },
        ]}
        testID="health-close"
      >
        {/* Decide with the facts in view. */}
        {summary ? (
          <View style={{ gap: tokens.spacing.xs, padding: tokens.spacing.md, borderRadius: tokens.radius.lg, borderWidth: 1, borderColor: colors.border }}>
            <InfoLine label={t('health.detail.daysSick')} value={format.numberSafe(summary.daysSick)} />
            <InfoLine label={t('health.detail.treatments')} value={format.numberSafe(summary.treatmentCount)} />
            <InfoLine label={t('health.detail.cost')} value={format.moneySafe(summary.totalCost)} />
          </View>
        ) : null}

        <Choice
          label={t('health.close.outcome')}
          required
          options={[
            { value: 'RECOVERED', label: t('health.status.recovered') },
            { value: 'MORTALITY', label: t('health.status.mortality') },
          ]}
          value={outcome}
          onChange={(v) => {
            setOutcome(v);
            setTried(false);
          }}
          testID="health-close-outcome"
        />

        {!died ? (
          <TextField
            label={t('health.field.note')}
            value={observation}
            onChangeText={setObservation}
            multiline
            maxLength={2000}
            optional
            testID="health-close-note"
          />
        ) : (
          <>
            <Text role="label" color="destructiveText" testID="health-close-warning">
              {t('health.close.deathWarning')}
            </Text>
            <Choice
              label={t('health.close.causeLabel')}
              required
              options={DEATH_CAUSES.map((c) => ({ value: c.value, label: t(c.labelKey) }))}
              value={cause}
              onChange={setCause}
              testID="health-close-cause"
            />
            <FieldError message={tried && !cause ? t('health.close.error.cause') : null} testID="health-close-error-cause" />
            <TextField
              label={`${t('health.close.details')} *`}
              accessibilityName={t('health.close.details')}
              value={notes}
              onChangeText={setNotes}
              multiline
              maxLength={2000}
              error={tried && !notes.trim() ? t('health.close.error.details') : undefined}
              testID="health-close-details"
            />
            <TextField label={t('health.close.vet')} value={vetSignOff} onChangeText={setVetSignOff} optional testID="health-close-vet" />
            <SymptomToggles value={symptoms} onChange={setSymptoms} testID="health-close-symptom" />
            <Choice
              label={t('health.close.postMortem')}
              options={[
                { value: 'yes', label: t('health.close.yes') },
                { value: 'no', label: t('health.close.no') },
              ]}
              value={postMortem}
              onChange={setPostMortem}
              testID="health-close-postmortem"
            />
            <Choice
              label={t('health.close.disposalMethod')}
              options={DISPOSAL_METHODS.map((m) => ({ value: m.value, label: t(m.labelKey) }))}
              value={disposalMethod}
              onChange={setDisposalMethod}
              testID="health-close-disposal"
            />
            <TextField
              label={t('health.close.disposalCost')}
              unit="৳"
              value={disposalCost}
              onChangeText={setDisposalCost}
              keyboardType="decimal-pad"
              optional
              error={cost.ok ? undefined : t('health.action.error.amount')}
              testID="health-close-disposal-cost"
            />
            <TextField
              label={t('health.close.disposalLocation')}
              value={disposalLocation}
              onChangeText={setDisposalLocation}
              optional
              testID="health-close-disposal-location"
            />
          </>
        )}
      </HealthSheetFrame>

      <HealthSheetFrame
        visible={visible && confirming}
        title={t('health.close.confirmTitle', { name })}
        onClose={() => setConfirming(false)}
        busy={busy}
        actions={[
          { label: t('health.close.saveDeath'), onPress: () => void send(), loading: busy, variant: 'destructive', testID: 'health-close-confirm' },
        ]}
        testID="health-close-confirm-sheet"
      >
        <Text role="body">{t('health.close.deathWarning')}</Text>
      </HealthSheetFrame>
    </>
  );
}
