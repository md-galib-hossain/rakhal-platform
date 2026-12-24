/**
 * Log treatment (T4-S2, online only): one card per medicine, one request per medicine (each takes its own stock).
 * A medicine that saved leaves the form, so a retry after a later failure never logs it twice. The vet fee is one
 * charge for the visit: it rides on the first request and is cleared once that request lands.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FieldHeader } from '../purchasing/PurchasingSheetFrame.tsx';
import { HealthSheetFrame } from './HealthSheetFrame.tsx';
import { Choice, FieldError, useOffline, useWriteError } from './action-common.tsx';
import {
  MAX_TREATMENT_LINES,
  ROUTES,
  ROUTE_KEYS,
  compatibleUnits,
  lineProblem,
  newLine,
  parseUnits,
  readFee,
  treatmentBody,
  type TreatmentLine,
  type Unit,
} from './case-actions-model.ts';
import { MedicinePickerSheet } from './MedicinePickerSheet.tsx';

export interface LogTreatmentSheetProps {
  visible: boolean;
  caseId: string;
  onClose: () => void;
  /** Something reached the server: reload the case. */
  onChanged: () => void;
  onSaved: (message: string) => void;
}

export function LogTreatmentSheet({ visible, caseId, onClose, onChanged, onSaved }: LogTreatmentSheetProps) {
  const { client, permissions } = useAuth();
  const { t } = useLocale();
  const format = useFormat();
  const { tokens, colors } = useTheme();
  const offline = useOffline();
  const writeError = useWriteError();
  const canPick = can(permissions, 'inventory.read');

  const nextKey = useRef(1);
  const [lines, setLines] = useState<TreatmentLine[]>(() => [newLine('1', !canPick)]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [vetCost, setVetCost] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  // Synchronous guard: two taps in one frame must log once.
  const saving = useRef(false);

  useEffect(() => {
    if (!visible) return;
    nextKey.current = 1;
    setLines([newLine('1', !canPick)]);
    setVetCost('');
    setTried(false);
    setBusy(false);
    setError(null);
    setPicking(null);
    saving.current = false;
  }, [visible, caseId, canPick]);

  useEffect(() => {
    if (!visible || !canPick) return;
    let active = true;
    client
      .get<unknown>('/inventory/units')
      .then((res) => {
        if (active) setUnits(parseUnits(res.data));
      })
      .catch(() => undefined); // the unit is typed instead
    return () => {
      active = false;
    };
  }, [visible, canPick, client]);

  const hasUnits = units.length > 0;
  const fee = readFee(vetCost);
  const patch = (key: string, change: Partial<TreatmentLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...change } : l)));

  const save = async () => {
    if (saving.current) return;
    setTried(true);
    if (!fee.ok || lines.some((l) => lineProblem(l, hasUnits))) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    let saved = 0;
    let fees = fee.amount;
    for (const line of lines) {
      try {
        await client.post(`/health/cases/${encodeURIComponent(caseId)}/log-treatment`, treatmentBody(line, units, fees));
        saved += 1;
        if (fees !== null) {
          fees = null;
          setVetCost('');
        }
        setLines((prev) => prev.filter((l) => l.key !== line.key));
      } catch (e) {
        const name = line.manual ? line.name.trim() : (line.medicine?.name ?? '');
        setError(t('health.treat.lineFailed', { medicine: name, reason: writeError(e) }));
        saving.current = false;
        setBusy(false);
        onChanged();
        return;
      }
    }
    onChanged();
    onSaved(saved === 1 ? t('health.treat.saved') : t('health.treat.savedMany', { count: format.numberSafe(saved) }));
  };

  return (
    <>
      <HealthSheetFrame
        visible={visible}
        title={t('health.treat.title')}
        onClose={onClose}
        busy={busy}
        error={error}
        notice={offline ? t('health.action.offline') : null}
        actions={[
          { label: t('health.treat.save'), onPress: () => void save(), loading: busy, disabled: offline, testID: 'health-treat-save' },
        ]}
        testID="health-treat"
      >
        {lines.map((line, index) => {
          const problem = tried ? lineProblem(line, hasUnits) : null;
          const unitOptions = line.manual ? units : compatibleUnits(units, line.medicine?.unitId ?? null);
          const stock = line.medicine?.stock ?? 0;
          return (
            <View
              key={line.key}
              testID={`health-treat-line-${index}`}
              style={{
                gap: tokens.spacing.sm,
                padding: tokens.spacing.md,
                borderRadius: tokens.radius.lg,
                borderWidth: 1,
                borderColor: problem ? colors.destructive : colors.border,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
                <Text role="label" weight="semibold" style={{ flex: 1 }}>
                  {t('health.treat.medicineN', { n: format.numberSafe(index + 1) })}
                </Text>
                {lines.length > 1 ? (
                  <Button
                    label={t('health.treat.remove')}
                    accessibilityLabel={t('health.treat.removeN', { n: format.numberSafe(index + 1) })}
                    variant="ghost"
                    size="md"
                    fullWidth={false}
                    disabled={busy}
                    onPress={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                    testID={`health-treat-remove-${index}`}
                  />
                ) : null}
              </View>

              {canPick ? (
                <Choice
                  label={t('health.treat.source')}
                  required
                  options={[
                    { value: 'inventory', label: t('health.treat.fromInventory') },
                    { value: 'typed', label: t('health.treat.typed') },
                  ]}
                  value={line.manual ? 'typed' : 'inventory'}
                  onChange={(source) => {
                    const manual = source === 'typed';
                    if (manual !== line.manual) patch(line.key, { manual, medicine: null, name: '', unitId: '' });
                  }}
                  testID={`health-treat-source-${index}`}
                />
              ) : null}

              {line.manual ? (
                <TextField
                  label={`${t('health.treat.medicineName')} *`}
                  accessibilityName={t('health.treat.medicineName')}
                  value={line.name}
                  onChangeText={(name) => patch(line.key, { name })}
                  hint={t('health.treat.typedHint')}
                  testID={`health-treat-name-${index}`}
                />
              ) : (
                <View style={{ gap: tokens.spacing.xs }}>
                  <FieldHeader label={t('health.treat.medicine')} required />
                  <PressableSurface
                    accessibilityRole="button"
                    accessibilityLabel={line.medicine ? line.medicine.name : t('health.treat.pickMedicine')}
                    pressedStyle="overlay"
                    disabled={busy}
                    onPress={() => setPicking(line.key)}
                    testID={`health-treat-pick-${index}`}
                    style={{
                      minHeight: tokens.touchTarget.min,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: tokens.spacing.sm,
                      paddingHorizontal: tokens.spacing.md,
                      paddingVertical: tokens.spacing.sm,
                      borderRadius: tokens.radius.md,
                      borderWidth: 1,
                      borderColor: colors.inputBorder,
                    }}
                  >
                    <Text role="body" color={line.medicine ? 'foreground' : 'mutedForeground'} style={{ flex: 1 }}>
                      {line.medicine?.name ?? t('health.treat.pickMedicine')}
                    </Text>
                    <Glyph name="chevronRight" size={16} color="mutedForeground" />
                  </PressableSurface>
                  {line.medicine ? (
                    <Text role="caption" color={stock > 0 ? 'mutedForeground' : 'destructiveText'}>
                      {stock > 0
                        ? t('health.treat.inStock', { stock: format.numberSafe(stock), unit: line.medicine.unitSymbol })
                        : t('health.treat.outOfStock')}
                    </Text>
                  ) : null}
                </View>
              )}

              <TextField
                label={`${t('health.treat.dose')} *`}
                accessibilityName={t('health.treat.dose')}
                value={line.dose}
                onChangeText={(dose) => patch(line.key, { dose })}
                keyboardType="decimal-pad"
                testID={`health-treat-dose-${index}`}
              />
              {!hasUnits ? (
                <TextField
                  label={t('health.treat.unit')}
                  value={line.unitText}
                  onChangeText={(unitText) => patch(line.key, { unitText })}
                  testID={`health-treat-unit-text-${index}`}
                />
              ) : unitOptions.length > 0 ? (
                <Choice
                  label={t('health.treat.unit')}
                  required
                  options={unitOptions.map((u) => ({ value: u.id, label: u.symbol }))}
                  value={line.unitId || null}
                  onChange={(unitId) => patch(line.key, { unitId })}
                  testID={`health-treat-unit-${index}`}
                />
              ) : null}
              <Choice
                label={t('health.treat.route')}
                required
                options={ROUTES.map((r) => ({ value: r, label: t(ROUTE_KEYS[r]) }))}
                value={line.route}
                onChange={(route) => patch(line.key, { route })}
                testID={`health-treat-route-${index}`}
              />
              <FieldError message={problem ? t(problem) : null} testID={`health-treat-error-${index}`} />
            </View>
          );
        })}

        <Button
          label={t('health.treat.addMedicine')}
          variant="secondary"
          size="md"
          leadingIcon="plus"
          disabled={busy || lines.length >= MAX_TREATMENT_LINES}
          onPress={() => {
            nextKey.current += 1;
            setLines((prev) => [...prev, newLine(String(nextKey.current), !canPick, prev[prev.length - 1]?.route)]);
          }}
          testID="health-treat-add"
        />

        <TextField
          label={t('health.treat.vetCost')}
          unit="৳"
          value={vetCost}
          onChangeText={setVetCost}
          keyboardType="decimal-pad"
          optional
          hint={t('health.treat.vetCostHint')}
          error={fee.ok ? undefined : t('health.action.error.amount')}
          testID="health-treat-vet-cost"
        />
      </HealthSheetFrame>

      {/* Beside the form sheet, not inside its scroller (LESSONS 2026-12-23). */}
      <MedicinePickerSheet
        visible={visible && picking !== null}
        onClose={() => setPicking(null)}
        onPick={(medicine) => {
          // A new medicine starts at its own stock unit: the previous unit may not convert.
          if (picking) patch(picking, { medicine, unitId: medicine.unitId ?? '' });
          setPicking(null);
        }}
      />
    </>
  );
}
