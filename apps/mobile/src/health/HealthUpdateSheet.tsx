/** Health update (T4-S2, online only). The chosen progress becomes the case's status on the server. */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { PurchasingSheetFrame } from '../purchasing/PurchasingSheetFrame.tsx';
import { Choice, FieldError, SymptomToggles, useOffline, useWriteError } from './action-common.tsx';
import {
  APPEARANCES,
  APPEARANCE_KEYS,
  APPETITES,
  APPETITE_KEYS,
  PROGRESS,
  updateBody,
  type Appearance,
  type Appetite,
  type Progress,
} from './case-actions-model.ts';
import { FEVER_ABOVE, readTemperature } from './health-model.ts';

const PROGRESS_LABEL = {
  IMPROVING: 'health.status.improving',
  STABLE: 'health.status.stable',
  WORSENING: 'health.status.worsening',
} as const;

export interface HealthUpdateSheetProps {
  visible: boolean;
  caseId: string;
  /** The case's symptoms now: the update replaces them. */
  symptoms: readonly string[];
  onClose: () => void;
  onChanged: () => void;
  onSaved: (message: string) => void;
}

export function HealthUpdateSheet({ visible, caseId, symptoms, onClose, onChanged, onSaved }: HealthUpdateSheetProps) {
  const { client } = useAuth();
  const { t } = useLocale();
  const offline = useOffline();
  const writeError = useWriteError();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [temperatureText, setTemperatureText] = useState('');
  const [appetite, setAppetite] = useState<Appetite | null>(null);
  const [appearance, setAppearance] = useState<Appearance | null>(null);
  const [observation, setObservation] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saving = useRef(false);
  const current = useRef(symptoms);
  current.current = symptoms;

  useEffect(() => {
    if (!visible) return;
    setProgress(null);
    setPicked([...current.current]);
    setTemperatureText('');
    setAppetite(null);
    setAppearance(null);
    setObservation('');
    setTried(false);
    setBusy(false);
    setError(null);
    saving.current = false;
  }, [visible, caseId]);

  const temperature = readTemperature(temperatureText);
  const temperatureError =
    temperature.state === 'invalid'
      ? t('health.report.error.temperature')
      : tried && temperature.state === 'empty'
        ? t('health.update.error.temperature')
        : undefined;

  const save = async () => {
    if (saving.current) return;
    setTried(true);
    if (!progress || temperature.state !== 'ok') return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      await client.post(
        `/health/cases/${encodeURIComponent(caseId)}/health-update`,
        updateBody({ progress, symptoms: picked, temperature: temperature.value, appetite, appearance, observation }),
      );
      onChanged();
      onSaved(t('health.update.saved'));
    } catch (e) {
      saving.current = false;
      setError(writeError(e));
      setBusy(false);
      onChanged();
    }
  };

  return (
    <PurchasingSheetFrame
      visible={visible}
      title={t('health.update.title')}
      onClose={onClose}
      busy={busy}
      error={error}
      notice={offline ? t('health.action.offline') : null}
      actions={[
        { label: t('health.update.save'), onPress: () => void save(), loading: busy, disabled: offline, testID: 'health-update-save' },
      ]}
      testID="health-update"
    >
      <Choice
        label={t('health.update.progress')}
        required
        options={PROGRESS.map((v) => ({ value: v, label: t(PROGRESS_LABEL[v]) }))}
        value={progress}
        onChange={setProgress}
        testID="health-update-progress"
      />
      <FieldError message={tried && !progress ? t('health.update.error.progress') : null} testID="health-update-error-progress" />

      <TextField
        label={`${t('health.field.temperature')} *`}
        accessibilityName={t('health.field.temperature')}
        unit="°C"
        value={temperatureText}
        onChangeText={setTemperatureText}
        keyboardType="decimal-pad"
        error={temperatureError}
        hint={temperature.state === 'ok' && temperature.value > FEVER_ABOVE ? t('health.report.feverHint') : undefined}
        testID="health-update-temperature"
      />

      <SymptomToggles value={picked} onChange={setPicked} testID="health-update-symptom" />

      <Choice
        label={t('health.update.appetite')}
        options={APPETITES.map((v) => ({ value: v, label: t(APPETITE_KEYS[v]) }))}
        value={appetite}
        onChange={setAppetite}
        testID="health-update-appetite"
      />
      <Choice
        label={t('health.update.appearance')}
        options={APPEARANCES.map((v) => ({ value: v, label: t(APPEARANCE_KEYS[v]) }))}
        value={appearance}
        onChange={setAppearance}
        testID="health-update-appearance"
      />

      <TextField
        label={t('health.field.note')}
        value={observation}
        onChangeText={setObservation}
        multiline
        maxLength={2000}
        optional
        testID="health-update-note"
      />
    </PurchasingSheetFrame>
  );
}
