/**
 * LogMilkModal: Compact single-animal milk logging sheet opened from the Overview tab.
 * Strictly adheres to ADR-006 (offline-safe outbox enqueue) and ADR-007 (zero drop shadows).
 */
import { useEffect, useRef, useState } from 'react';
import { TextInput, useWindowDimensions, View } from 'react-native';
import { Stepped } from '../../components/forms/Stepped.tsx';
import { shouldStack } from '../../components/internal/layout-rules.ts';
import Svg, { Path } from 'react-native-svg';
import { farmDayKey } from '@rakhal/domain';
import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { Glyph } from '../../components/internal/Glyph.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../../components/internal/SheetModal.tsx';
import { DatePickerSheet } from '../../components/picker/DatePickerSheet.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { DropletIcon } from '../../milk/DropletIcon.tsx';
import { MoonIcon, SunCloudIcon, SunIcon } from '../../milk/MilkCustomIcons.tsx';
import { TankIcon } from '../../milk/TankIcon.tsx';
import { TankSelectorSheet, type MilkTankOption } from '../../milk/TankSelectorSheet.tsx';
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
import { CalendarIcon, ChevronRightIcon } from '../CattleIcons.tsx';
import { parseLocalDayMs, type CattleDetail } from '../cattle-detail-model.ts';
import { KeyboardScrollView } from '../../components/internal/KeyboardRoom.tsx';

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
  defaultTankId?: string;
  tanks?: Array<{
    id?: string;
    name?: string;
    tankType?: string;
    totalCapacityL?: number | null;
    currentVolumeL?: number | null;
    isPrimary?: boolean;
  }>;
  entries?: Array<{
    cattleId?: string;
    tankId?: string;
    tankName?: string;
    log?: {
      morningL?: number | null;
      noonL?: number | null;
      eveningL?: number | null;
      nightL?: number | null;
      updatedAt?: Record<string, string>;
      tankIds?: Record<string, string>;
      tankNames?: Record<string, string>;
    };
  }>;
}

function sanitizeDecimalInput(raw: string): string {
  const ascii = raw.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
  const clean = ascii.replace(/[^0-9.]/g, '');
  const parts = clean.split('.');
  return parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : clean;
}

function extractRawTanks(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as { items?: unknown; tanks?: unknown };
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.tanks)) return obj.tanks;
  }
  return [];
}

function parseTanks(rawRows: unknown[]): MilkTankOption[] {
  const result: MilkTankOption[] = [];
  for (const row of rawRows) {
    if (!row || typeof row !== 'object') continue;
    const tk = row as Record<string, unknown>;
    if (tk.deletedAt) continue;
    if (typeof tk.id !== 'string' || tk.id.length === 0) continue;
    result.push({
      id: tk.id,
      name: typeof tk.name === 'string' && tk.name.trim().length > 0 ? tk.name : tk.id,
      tankType: typeof tk.tankType === 'string' ? tk.tankType : 'SELLABLE',
      totalCapacityL: typeof tk.totalCapacityL === 'number' ? tk.totalCapacityL : null,
      currentVolumeL: typeof tk.currentVolumeL === 'number' ? tk.currentVolumeL : null,
      isPrimary: tk.isPrimary === true,
    });
  }
  return result;
}

function parseSessionConfigObject(cfg: Record<string, unknown> | null | undefined): MilkSession[] | null {
  if (!cfg || typeof cfg !== 'object') return null;
  const active: MilkSession[] = [];
  if (cfg.morning) active.push('MORNING');
  if (cfg.noon) active.push('NOON');
  if (cfg.evening) active.push('EVENING');
  if (cfg.night) active.push('NIGHT');
  return active.length > 0 ? active : null;
}

function parseConfiguredSessions(data: MilkLogApiResponse | null | undefined): MilkSession[] | null {
  if (!data || typeof data !== 'object') return null;
  if (Array.isArray(data.configuredSessions)) {
    const valid = DEFAULT_SESSIONS.filter((s) => data.configuredSessions!.includes(s));
    if (valid.length > 0) return valid;
  }
  if (data.sessionConfig && typeof data.sessionConfig === 'object') {
    return parseSessionConfigObject(data.sessionConfig as Record<string, unknown>);
  }
  return null;
}

function pickDefaultTankId(tanks: MilkTankOption[], hasMilkHold: boolean): string | null {
  if (!Array.isArray(tanks) || tanks.length === 0) return null;
  if (hasMilkHold) {
    const withholding = tanks.find((tk) => tk.tankType === 'WITHHOLDING');
    if (withholding) return withholding.id;
  }
  const primary =
    tanks.find((tk) => tk.isPrimary === true) ??
    tanks.find((tk) => tk.tankType === 'SELLABLE') ??
    tanks[0];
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
  const stacked = shouldStack(useWindowDimensions().fontScale);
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
  const [tankNameMap, setTankNameMap] = useState<Partial<Record<MilkSession, string>>>({});
  const [tanks, setTanks] = useState<MilkTankOption[]>([]);
  const [defaultTankId, setDefaultTankId] = useState<string | null>(null);
  const [tankSheetOpen, setTankSheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const syncRef = useRef(sync);
  syncRef.current = sync;
  const sessionRef = useRef(session);
  sessionRef.current = session;

  // Reset transient state each time modal opens
  useEffect(() => {
    if (!visible) return;
    setDate(farmDayKey(Date.now()));
    setSession(defaultSessionByClock());
    setYieldText('');
    setSessionYields({});
    setBaseUpdatedAtMap({});
    setTankIdMap({});
    setTankNameMap({});
    setTanks([]);
    setDefaultTankId(null);
    setTankSheetOpen(false);
    setError(null);
    setDatePickerOpen(false);
  }, [visible]);

  // Best-effort prefill when modal is open or date changes (cache + live API, silent fallback when offline)
  useEffect(() => {
    if (!visible) return;
    let active = true;
    const hasMilkHold = Boolean(detail.hasMilkHold);

    void (async () => {
      let cachedTanks: MilkTankOption[] = [];
      let cachedSessions: MilkSession[] | null = null;
      let resolvedSession = sessionRef.current;

      try {
        const [tanksRes, sessionCfgRes] = await Promise.allSettled([
          syncRef.current.readCache('milkTanks'),
          syncRef.current.readSessionConfig(),
        ]);
        if (!active) return;

        if (tanksRes.status === 'fulfilled') {
          cachedTanks = parseTanks(tanksRes.value);
          if (cachedTanks.length > 0) {
            setTanks(cachedTanks);
            setDefaultTankId(pickDefaultTankId(cachedTanks, hasMilkHold));
          }
        }

        if (sessionCfgRes.status === 'fulfilled' && sessionCfgRes.value) {
          cachedSessions = parseSessionConfigObject(sessionCfgRes.value);
          if (cachedSessions) {
            setConfiguredSessions(cachedSessions);
            if (!cachedSessions.includes(resolvedSession)) {
              resolvedSession = defaultSessionByClock(new Date(), cachedSessions);
              setSession(resolvedSession);
            }
          }
        }
      } catch {
        // Cache unavailable: ignore and proceed to live API
      }

      const [milkLogResult, milkTanksResult] = await Promise.allSettled([
        client.get<unknown>('/milk/log', { query: { date } }),
        client.get<unknown>('/inventory/milk-tanks'),
      ]);
      if (!active) return;

      const milkLogData =
        milkLogResult.status === 'fulfilled' &&
        milkLogResult.value?.data &&
        typeof milkLogResult.value.data === 'object'
          ? (milkLogResult.value.data as MilkLogApiResponse)
          : null;

      const liveApiTanks =
        milkTanksResult.status === 'fulfilled'
          ? parseTanks(extractRawTanks(milkTanksResult.value?.data))
          : [];
      const milkLogTanks = milkLogData ? parseTanks(extractRawTanks(milkLogData.tanks)) : [];

      const parsedTanks =
        liveApiTanks.length > 0
          ? liveApiTanks
          : milkLogTanks.length > 0
            ? milkLogTanks
            : cachedTanks;

      setTanks(parsedTanks);
      const resolvedDefaultTankId =
        !hasMilkHold && typeof milkLogData?.defaultTankId === 'string' && milkLogData.defaultTankId.length > 0
          ? milkLogData.defaultTankId
          : pickDefaultTankId(parsedTanks, hasMilkHold);
      setDefaultTankId(resolvedDefaultTankId);

      const liveSessions = parseConfiguredSessions(milkLogData);
      const sessions = liveSessions ?? cachedSessions ?? [...DEFAULT_SESSIONS];
      setConfiguredSessions(sessions);

      if (!sessions.includes(resolvedSession)) {
        resolvedSession = defaultSessionByClock(new Date(), sessions);
        setSession(resolvedSession);
      }

      if (!milkLogData) return;

      const entry = Array.isArray(milkLogData.entries)
        ? milkLogData.entries.find((item) => item.cattleId === detail.id)
        : undefined;

      const nextYields: Partial<Record<MilkSession, number>> = {};
      const nextUpdatedAt: Partial<Record<MilkSession, string>> = {};
      const nextTankIds: Partial<Record<MilkSession, string>> = {};
      const nextTankNames: Partial<Record<MilkSession, string>> = {};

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
          const tName = log.tankNames?.[s] ?? entry?.tankName;
          if (typeof tName === 'string' && tName.length > 0) {
            nextTankNames[s] = tName;
          }
        }
      }

      setSessionYields(nextYields);
      setBaseUpdatedAtMap(nextUpdatedAt);
      setTankIdMap(nextTankIds);
      setTankNameMap(nextTankNames);

      const prefill = nextYields[resolvedSession];
      setYieldText(prefill !== undefined ? String(prefill) : '');
    })();

    return () => {
      active = false;
    };
  }, [visible, date, client, sync.ready, detail.id, detail.hasMilkHold]);

  const handleClose = () => {
    if (submitting) return;
    setDatePickerOpen(false);
    setTankSheetOpen(false);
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
      // Saved and submitted together: an entry only reaches its tank on submit.
      await sync.enqueueBatch([
        {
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
        },
        { endpoint: 'milk.submit', method: 'POST', path: '/milk/submit', body: { date, session } },
      ]);
      try {
        await sync.syncNow();
      } catch {
        // Best-effort flush; offline enqueue already succeeded
      }
      sync.invalidate(['milk', 'cattle', 'dashboard']);
      onSuccess?.();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common.error.generic'));
    } finally {
      setSubmitting(false);
    }
  };

  const animalLabel = detail.name || detail.tagNumber;
  const activeTankId = tankIdMap[session] ?? defaultTankId;
  const matchedTank = activeTankId ? tanks.find((tk) => tk.id === activeTankId) : undefined;
  const selectedTankName = matchedTank?.name ?? tankNameMap[session] ?? t('milk.selectTank');

  const renderSessionIcon = (s: MilkSession, isSelected: boolean) => {
    if (isSelected) {
      const activeColor = colors.primaryForeground;
      switch (s) {
        case 'MORNING':
          return <SunIcon size={16} color={activeColor} />;
        case 'NOON':
          return <SunIcon size={16} color={activeColor} />;
        case 'EVENING':
          return <SunCloudIcon size={16} color={activeColor} />;
        case 'NIGHT':
          return <MoonIcon size={16} color={activeColor} />;
      }
    }

    switch (s) {
      case 'MORNING':
        return <SunIcon size={16} color={colors.sessionMorning} />;
      case 'NOON':
        return <SunIcon size={16} color={colors.sessionNoon} />;
      case 'EVENING':
        return <SunCloudIcon size={16} color={colors.sessionEvening} />;
      case 'NIGHT':
        return <MoonIcon size={16} color={colors.sessionNight} />;
    }
  };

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
          <KeyboardScrollView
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
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {configuredSessions.map((s) => {
                  const isSelected = session === s;
                  const hasYield = sessionYields[s] !== undefined;
                  return (
                    <PressableSurface
                      key={s}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      pressedStyle="overlay"
                      testID={`log-milk-session-${s.toLowerCase()}`}
                      onPress={() => handleSelectSession(s)}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        paddingVertical: 7,
                        paddingHorizontal: 4,
                        borderRadius: radius.full,
                        backgroundColor: isSelected ? colors.primary : colors.card,
                        borderWidth: 1,
                        borderColor: isSelected ? colors.primary : colors.border,
                        minHeight: 38,
                        gap: 4,
                        position: 'relative',
                      }}
                    >
                      {renderSessionIcon(s, isSelected)}
                      <Text
                        role="caption"
                        style={{
                          fontSize: 12,
                          fontWeight: isSelected ? '700' : '600',
                          color: isSelected ? colors.primaryForeground : colors.foreground,
                        }}
                        numberOfLines={1}
                      >
                        {t(SESSION_LABEL_KEYS[s])}
                      </Text>

                      {hasYield && !isSelected ? (
                        <View
                          testID={`log-milk-session-dot-${s.toLowerCase()}`}
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: radius.full,
                            backgroundColor: colors.primary,
                          }}
                        />
                      ) : null}
                    </PressableSurface>
                  );
                })}
              </View>
            </View>

            {/* Side-by-Side Yield Input + Tank Switcher */}
            <View style={{ gap: 6 }}>
              <Text role="caption" style={{ fontWeight: '600', color: colors.mutedForeground }}>
                {t('cattle.logMilk.yieldLabel')}
              </Text>
              <View style={{ flexDirection: stacked ? 'column' : 'row', alignItems: 'stretch', gap: 8 }}>
                <View style={stacked ? undefined : { flex: 2.3, minWidth: 0 }}>
                {/* Yield Input Pill with Droplet */}
                <Stepped
                  value={yieldText}
                  onChangeText={handleYieldChange}
                  label={t('cattle.logMilk.yieldLabel')}
                  digits="latn"
                  disabled={detail.hasMilkHold || submitting}
                  testID="log-milk-yield-input"
                >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: error ? colors.destructive : colors.border,
                    borderRadius: radius.md,
                    backgroundColor: detail.hasMilkHold ? colors.muted : colors.card,
                    paddingHorizontal: 8,
                    minHeight: 48,
                    opacity: detail.hasMilkHold ? 0.6 : 1,
                    gap: 4,
                  }}
                >
                  <DropletIcon
                    size={16}
                    color={detail.hasMilkHold ? colors.mutedForeground : colors.primary}
                  />
                  <TextInput
                    value={yieldText}
                    onChangeText={handleYieldChange}
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    placeholder="0.0"
                    placeholderTextColor={colors.mutedForeground}
                    editable={!detail.hasMilkHold && !submitting}
                    accessibilityLabel={`${t('cattle.logMilk.yieldLabel')}, ${t('cattle.unit.litre')}`}
                    testID="log-milk-yield-input"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      paddingHorizontal: 0,
                      color: colors.foreground,
                      fontSize: 15,
                      fontWeight: '700',
                      paddingVertical: 6,
                    }}
                  />
                  <Text role="caption" color="mutedForeground" style={{ fontSize: 13, fontWeight: '600' }}>
                    {t('cattle.unit.litre')}
                  </Text>
                </View>
                </Stepped>
                </View>

                {/* Milk Tank Selector Chip */}
                <PressableSurface
                  accessibilityRole="button"
                  accessibilityLabel={`${selectedTankName}, ${t('milk.selectTank')}`}
                  pressedStyle="overlay"
                  disabled={Boolean(detail.hasMilkHold) || submitting}
                  onPress={() => {
                    if (tanks.length > 0) {
                      setTankSheetOpen(true);
                    }
                  }}
                  testID="log-milk-tank-btn"
                  style={{
                    flex: stacked ? undefined : 1,
                    minWidth: 0,
                    gap: 4,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 8,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: detail.hasMilkHold ? colors.destructiveTint : colors.border,
                    backgroundColor: detail.hasMilkHold ? colors.destructiveTint : colors.card,
                    minHeight: 48,
                    opacity: detail.hasMilkHold ? 0.7 : 1,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                    <TankIcon
                      size={15}
                      color={detail.hasMilkHold ? colors.destructive : colors.primary}
                    />
                    <Text
                      role="caption"
                      color={detail.hasMilkHold ? 'destructiveText' : 'foreground'}
                      style={{ fontSize: 12, fontWeight: '600', flexShrink: 1 }}
                      numberOfLines={2}
                      ellipsizeMode="tail"
                      testID="log-milk-tank-name"
                    >
                      {selectedTankName}
                    </Text>
                  </View>
                  {!detail.hasMilkHold ? (
                    <Svg width={10} height={10} viewBox="0 0 24 24" fill="none">
                      <Path
                        d="M6 9L12 15L18 9"
                        stroke={colors.mutedForeground}
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  ) : null}
                </PressableSurface>
              </View>
            </View>
          </KeyboardScrollView>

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

      <TankSelectorSheet
        visible={tankSheetOpen}
        onClose={() => setTankSheetOpen(false)}
        tanks={tanks}
        selectedTankId={activeTankId}
        onSelectTank={(tankId) => {
          const picked = tanks.find((tk) => tk.id === tankId);
          setTankIdMap((prev) => ({ ...prev, [session]: tankId }));
          if (picked) {
            setTankNameMap((prev) => ({ ...prev, [session]: picked.name }));
          }
        }}
        testID="log-milk-tank-selector"
      />
    </>
  );
}
