/**
 * LogMilkModal: Compact single-animal milk logging sheet opened from the Overview tab.
 * Strictly adheres to ADR-006 (offline-safe outbox enqueue) and ADR-007 (zero drop shadows).
 */
import { useEffect, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { farmDayKey } from '@rakhal/domain';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { Glyph } from '../../components/internal/Glyph.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../../components/picker/DatePickerSheet.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import {
  DEFAULT_SESSIONS,
  SESSION_LABEL_KEYS,
  defaultSessionByClock,
  type MilkSession,
} from '../../milk/milk-model.ts';
import { useSync } from '../../offline/SyncProvider.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { radius } from '../../theme/tokens.ts';
import { CalendarIcon, ChevronRightIcon, DropletsIcon } from '../CattleIcons.tsx';
import { parseLocalDayMs, type CattleDetail } from '../cattle-detail-model.ts';

export interface LogMilkModalProps {
  visible: boolean;
  onClose: () => void;
  detail: CattleDetail;
  onSuccess?: () => void;
  testID?: string;
}

interface MilkLogApiResponse {
  configuredSessions?: string[];
  sessionConfig?: {
    morning?: boolean;
    noon?: boolean;
    evening?: boolean;
    night?: boolean;
  };
  tanks?: Array<{
    id?: string;
    tankType?: string;
    isPrimary?: boolean;
  }>;
  entries?: Array<{
    cattleId?: string;
    tankId?: string;
    log?: {
      morningL?: number | null;
      noonL?: number | null;
      eveningL?: number | null;
      nightL?: number | null;
      updatedAt?: Record<string, string>;
      tankIds?: Record<string, string>;
    };
  }>;
}

function sanitizeDecimalInput(raw: string): string {
  const ascii = raw.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
  const clean = ascii.replace(/[^0-9.]/g, '');
  const parts = clean.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : clean;
}

function parseConfiguredSessions(data: MilkLogApiResponse): MilkSession[] {
  if (Array.isArray(data.configuredSessions)) {
    const valid = DEFAULT_SESSIONS.filter((s) => data.configuredSessions!.includes(s));
    if (valid.length > 0) return valid;
  }
  if (data.sessionConfig && typeof data.sessionConfig === 'object') {
    const active: MilkSession[] = [];
    if (data.sessionConfig.morning) active.push('MORNING');
    if (data.sessionConfig.noon) active.push('NOON');
    if (data.sessionConfig.evening) active.push('EVENING');
    if (data.sessionConfig.night) active.push('NIGHT');
    if (active.length > 0) return active;
  }
  return [...DEFAULT_SESSIONS];
}

function pickDefaultTankId(tanks: MilkLogApiResponse['tanks'], hasMilkHold: boolean): string | null {
  if (!Array.isArray(tanks) || tanks.length === 0) return null;
  if (hasMilkHold) {
    const withholding = tanks.find((tk) => tk.tankType === 'WITHHOLDING' && typeof tk.id === 'string');
    if (withholding?.id) return withholding.id;
  }
  const primary =
    tanks.find((tk) => tk.isPrimary === true && typeof tk.id === 'string') ??
    tanks.find((tk) => tk.tankType === 'SELLABLE' && typeof tk.id === 'string') ??
    tanks.find((tk) => typeof tk.id === 'string');
  return primary?.id ?? null;
}

const SESSION_LOG_FIELD: Record<MilkSession, 'morningL' | 'noonL' | 'eveningL' | 'nightL'> = {
  MORNING: 'morningL',
  NOON: 'noonL',
  EVENING: 'eveningL',
  NIGHT: 'nightL',
};

export function LogMilkModal({
  visible,
  onClose,
  detail,
  onSuccess,
  testID = 'log-milk-modal',
}: LogMilkModalProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { client } = useAuth();
  const sync = useSync();

  const [date, setDate] = useState(() => farmDayKey(Date.now()));
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [configuredSessions, setConfiguredSessions] = useState<MilkSession[]>([...DEFAULT_SESSIONS]);
  const [session, setSession] = useState<MilkSession>(() => defaultSessionByClock());
  const [yieldText, setYieldText] = useState('');
  const [sessionYields, setSessionYields] = useState<Partial<Record<MilkSession, number>>>({});
  const [baseUpdatedAtMap, setBaseUpdatedAtMap] = useState<Partial<Record<MilkSession, string>>>({});
  const [tankIdMap, setTankIdMap] = useState<Partial<Record<MilkSession, string>>>({});
  const [defaultTankId, setDefaultTankId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset transient state each time modal opens
  useEffect(() => {
    if (!visible) return;
    setDate(farmDayKey(Date.now()));
    setSession(defaultSessionByClock());
    setYieldText('');
    setSessionYields({});
    setBaseUpdatedAtMap({});
    setTankIdMap({});
    setDefaultTankId(null);
    setError(null);
    setDatePickerOpen(false);
  }, [visible]);

  // Best-effort prefill when modal is open or date changes (silent fallback when offline)
  useEffect(() => {
    if (!visible) return;
    let active = true;

    void (async () => {
      try {
        const res = await client.get<MilkLogApiResponse>('/milk/log', { query: { date } });
        if (!active || !res.data) return;

        const data = res.data;
        const sessions = parseConfiguredSessions(data);
        setConfiguredSessions(sessions);
        setDefaultTankId(pickDefaultTankId(data.tanks, Boolean(detail.hasMilkHold)));

        const nextSession = sessions.includes(session)
          ? session
          : defaultSessionByClock(new Date(), sessions);
        if (nextSession !== session) {
          setSession(nextSession);
        }

        const entry = Array.isArray(data.entries)
          ? data.entries.find((item) => item.cattleId === detail.id)
          : undefined;

        const nextYields: Partial<Record<MilkSession, number>> = {};
        const nextUpdatedAt: Partial<Record<MilkSession, string>> = {};
        const nextTankIds: Partial<Record<MilkSession, string>> = {};

        const log = entry?.log;
        if (log && typeof log === 'object') {
          for (const s of DEFAULT_SESSIONS) {
            const val = log[SESSION_LOG_FIELD[s]];
            if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
              nextYields[s] = val;
            }
            const upd = log.updatedAt?.[s];
            if (typeof upd === 'string' && upd.length > 0) {
              nextUpdatedAt[s] = upd;
            }
            const tId = log.tankIds?.[s] ?? entry?.tankId;
            if (typeof tId === 'string' && tId.length > 0) {
              nextTankIds[s] = tId;
            }
          }
        }

        setSessionYields(nextYields);
        setBaseUpdatedAtMap(nextUpdatedAt);
        setTankIdMap(nextTankIds);

        const prefill = nextYields[nextSession];
        setYieldText(prefill !== undefined ? String(prefill) : '');
      } catch {
        // Offline or network failure: fail silently and keep manual entry working
      }
    })();

    return () => {
      active = false;
    };
  }, [visible, date, client, detail.id, detail.hasMilkHold]);

  const handleClose = () => {
    if (submitting) return;
    setDatePickerOpen(false);
    setError(null);
    onClose();
  };

  const handleSelectSession = (next: MilkSession) => {
    setSession(next);
    setError(null);
    const existing = sessionYields[next];
    setYieldText(existing !== undefined ? String(existing) : '');
  };

  const handleYieldChange = (raw: string) => {
    setError(null);
    setYieldText(sanitizeDecimalInput(raw));
  };

  const handleSubmit = async () => {
    if (detail.hasMilkHold || submitting) return;

    const trimmed = yieldText.trim();
    const parsedYield = Number.parseFloat(trimmed);
    if (!trimmed || !Number.isFinite(parsedYield) || parsedYield <= 0) {
      setError(t('cattle.logMilk.errorInvalidYield'));
      return;
    }

    setError(null);
    setSubmitting(true);

    const baseUpdatedAt = baseUpdatedAtMap[session];
    const tankId = tankIdMap[session] ?? defaultTankId;

    try {
      await sync.enqueue({
        endpoint: 'milk.saveLog',
        method: 'POST',
        path: '/milk/log',
        body: {
          date,
          session,
          entries: [
            {
              cattleId: detail.id,
              yieldL: parsedYield,
              ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
              ...(tankId ? { tankId } : {}),
            },
          ],
        },
      });
      try {
        await sync.syncNow();
      } catch {
        // Best-effort flush; offline enqueue already succeeded
      }
      onSuccess?.();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error.generic'));
    } finally {
      setSubmitting(false);
    }
  };

  const animalLabel = detail.name || detail.tagNumber;

  return (
    <>
      <SheetModal
        visible={visible}
        onRequestClose={handleClose}
        dismissable={!submitting}
        scrollable={false}
        maxHeightFraction={0.9}
        testID={testID}
      >
        <View style={{ flexShrink: 1, gap: 14 }}>
          {/* Header */}
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <SheetTitle>{t('cattle.logMilk.title')}</SheetTitle>
              <PressableSurface
                accessibilityRole="button"
                pressedStyle="overlay"
                accessibilityLabel={t('common.close')}
                testID="log-milk-close-btn"
                onPress={handleClose}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.muted,
                }}
              >
                <Glyph name="close" size={16} color="foreground" />
              </PressableSurface>
            </View>
            <Text role="body" style={{ color: colors.mutedForeground }}>
              {animalLabel}
            </Text>
          </View>

          {/* Medication Withdrawal Warning Banner */}
          {detail.hasMilkHold ? (
            <View
              testID="log-milk-hold-banner"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                padding: 12,
                borderRadius: radius.md,
                backgroundColor: colors.destructiveTint,
                borderWidth: 1,
                borderColor: colors.destructive,
              }}
            >
              <Glyph name="exclamation" size={20} color="destructive" />
              <Text role="body" style={{ flex: 1, color: colors.destructiveText, fontWeight: '600' }}>
                {t('cattle.logMilk.withholdingWarning')}
              </Text>
            </View>
          ) : null}

          {/* Scrollable Form Content */}
          <ScrollView
            style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={{ gap: 16, paddingBottom: 16, paddingHorizontal: 1 }}
            keyboardShouldPersistTaps="handled"
          >
            {error ? (
              <View
                testID="log-milk-error"
                style={{
                  padding: 12,
                  borderRadius: radius.md,
                  backgroundColor: colors.destructiveTint,
                  borderWidth: 1,
                  borderColor: colors.destructive,
                }}
              >
                <Text role="body" style={{ color: colors.destructiveText }}>
                  {error}
                </Text>
              </View>
            ) : null}

            {/* Date Selector Trigger */}
            <View style={{ gap: 6 }}>
              <Text role="caption" style={{ fontWeight: '600', color: colors.mutedForeground }}>
                {t('cattle.logMilk.date')}
              </Text>
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('cattle.logMilk.date')}
                pressedStyle="overlay"
                testID="log-milk-date-trigger"
                onPress={() => setDatePickerOpen(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  minHeight: 48,
                  paddingHorizontal: 14,
                  borderRadius: radius.md,
                  backgroundColor: colors.card,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                  <CalendarIcon size={18} color={colors.primary} />
                  <Text
                    role="body"
                    style={{ fontWeight: '600', color: colors.foreground }}
                    numberOfLines={1}
                    testID="log-milk-date-value"
                  >
                    {format.dateSafe(parseLocalDayMs(date))}
                  </Text>
                </View>
                <ChevronRightIcon size={18} color={colors.mutedForeground} />
              </PressableSurface>
            </View>

            {/* Session Selector Pills */}
            <View style={{ gap: 6 }}>
              <Text role="caption" style={{ fontWeight: '600', color: colors.mutedForeground }}>
                {t('milk.session.selector')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {configuredSessions.map((s) => {
                  const isSelected = session === s;
                  const existingYield = sessionYields[s];
                  return (
                    <PressableSurface
                      key={s}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      pressedStyle="overlay"
                      testID={`log-milk-session-${s.toLowerCase()}`}
                      onPress={() => handleSelectSession(s)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        minHeight: 44,
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: radius.md,
                        borderWidth: 1,
                        borderColor: isSelected ? colors.primary : colors.border,
                        backgroundColor: isSelected ? colors.primary : colors.card,
                      }}
                    >
                      <Text
                        role="body"
                        style={{
                          fontWeight: isSelected ? '700' : '500',
                          color: isSelected ? colors.primaryForeground : colors.foreground,
                        }}
                      >
                        {t(SESSION_LABEL_KEYS[s])}
                      </Text>
                      {existingYield !== undefined ? (
                        <Text
                          role="caption"
                          style={{
                            fontWeight: '700',
                            color: isSelected ? colors.primaryForeground : colors.primary,
                          }}
                        >
                          {`✓ ${format.numberSafe(existingYield, {
                            fractionDigits: Number.isInteger(existingYield) ? 0 : 1,
                          })} ${t('milk.unit')}`}
                        </Text>
                      ) : null}
                    </PressableSurface>
                  );
                })}
              </View>
            </View>

            {/* Numeric Milk Yield Input */}
            <View style={{ gap: 6 }}>
              <Text role="caption" style={{ fontWeight: '600', color: colors.mutedForeground }}>
                {t('cattle.logMilk.yieldLabel')}
              </Text>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  minHeight: 48,
                  paddingHorizontal: 14,
                  gap: 10,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: error ? colors.destructive : colors.inputBorder,
                  backgroundColor: detail.hasMilkHold ? colors.muted : colors.card,
                }}
              >
                <DropletsIcon size={18} color={detail.hasMilkHold ? colors.mutedForeground : colors.primary} />
                <TextInput
                  value={yieldText}
                  onChangeText={handleYieldChange}
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  placeholder="0.0"
                  placeholderTextColor={colors.mutedForeground}
                  editable={!detail.hasMilkHold && !submitting}
                  accessibilityLabel={`${t('cattle.logMilk.yieldLabel')}, ${t('milk.unit')}`}
                  testID="log-milk-yield-input"
                  style={{
                    flex: 1,
                    minHeight: 46,
                    fontSize: 16,
                    fontWeight: '600',
                    color: colors.foreground,
                    paddingVertical: 8,
                  }}
                />
                <Text role="body" style={{ fontWeight: '700', color: colors.mutedForeground }}>
                  {t('milk.unit')}
                </Text>
              </View>
            </View>
          </ScrollView>

          {/* Sticky Footer */}
          <View
            style={{
              flexDirection: 'row',
              gap: 12,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: colors.border,
              backgroundColor: colors.popover,
            }}
          >
            <View style={{ flex: 1 }}>
              <Button
                variant="secondary"
                size="md"
                label={t('common.cancel')}
                onPress={handleClose}
                disabled={submitting}
                testID="log-milk-cancel"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                variant="primary"
                size="md"
                label={submitting ? t('milk.saving') : t('milk.save')}
                onPress={handleSubmit}
                disabled={submitting || Boolean(detail.hasMilkHold)}
                loading={submitting}
                testID="log-milk-save"
              />
            </View>
          </View>
        </View>
      </SheetModal>

      <DatePickerSheet
        visible={datePickerOpen}
        onClose={() => setDatePickerOpen(false)}
        mode="single"
        value={date}
        maxDate={farmDayKey(Date.now())}
        showTime={false}
        onConfirmSingle={(picked) => {
          if (picked) {
            setDate(picked);
          }
        }}
        testID="log-milk-date-picker"
      />
    </>
  );
}
