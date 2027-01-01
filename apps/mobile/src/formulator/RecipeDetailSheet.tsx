/**
 * Recipe detail (T-20261221-galib-01): what is in a saved recipe, how it fits its target, and the actions that change
 * data: Finalize and Edit (`feed.update`), Archive (`feed.delete`); the server is the real gate, the buttons only follow
 * `can()`. Archive is a soft delete on the server (`DELETE /feed/concentrations/:id`) and is not refused for a recipe in use,
 * so the sheet reads `GET .../usage` first and names the plans and recipes that still use it (T-20261227-galib-09).
 *
 * Finalize first reads `GET .../inventory-check` (the same check the server enforces) and lists every line that is short;
 * the confirm button stays off until the stock is enough, because the server would answer 400 "Not enough ... in stock".
 * The finalize call carries an `Idempotency-Key` (added to the API in this PR): a double tap, or a retry after a timeout,
 * returns the first answer instead of deducting the stock twice (finding W7). The key is created when the finalize sheet
 * opens, so a retry of the same attempt reuses it and a new attempt gets a new one. Online only.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { IconButton } from '../components/actions/IconButton.tsx';
import { SkeletonList, SkeletonBlock, SkeletonGroup } from '../components/display/Skeleton.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { ConfirmSheet } from '../components/feedback/ConfirmSheet.tsx';
import { ErrorState } from '../components/feedback/StateMessage.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { FitGrid } from './FitGrid.tsx';
import { fitRows } from './fit.ts';
import { RECIPE_KIND_LABEL, newIdempotencyKey, parseInventoryCheck, parseUsage, toRecipeDetail, type InventoryCheck, type RecipeDetail, type RecipeRow, type RecipeUsage } from './formulator-model.ts';
import { useFitBands } from './useRequirement.ts';
import { GroupTargetNote } from './GroupTargetNote.tsx';
import { RecipeBuilderSheet } from './RecipeBuilderSheet.tsx';

export interface RecipeDetailSheetProps {
  recipe: RecipeRow | null;
  onClose: () => void;
  /** The list should reload: the recipe was edited, archived or finalized. */
  onChanged: () => void;
  testID?: string;
}

type Load = 'loading' | 'ready' | 'error';

/** Names listed before the rest is counted. */
const USAGE_NAMES_MAX = 4;

export function RecipeDetailSheet({ recipe, onClose, onChanged, testID = 'formulator-detail' }: RecipeDetailSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const toast = useToast();
  const bands = useFitBands(recipe !== null);

  const [detail, setDetail] = useState<RecipeDetail | null>(null);
  const [load, setLoad] = useState<Load>('loading');
  const [attempt, setAttempt] = useState(0);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [checkingUsage, setCheckingUsage] = useState(false);
  /** null = the check failed: the sheet says so rather than implying the recipe is unused. */
  const [usage, setUsage] = useState<RecipeUsage | null>(null);
  const [archiving, setArchiving] = useState(false);
  const archiveBusy = useRef(false);

  const id = recipe?.id ?? null;

  useEffect(() => {
    if (id === null) return;
    let alive = true;
    setLoad('loading');
    setDetail(null);
    client
      .get<unknown>(`/feed/concentrations/${encodeURIComponent(id)}`)
      .then((res) => {
        if (!alive) return;
        const parsed = toRecipeDetail(res.data);
        setDetail(parsed);
        setLoad(parsed ? 'ready' : 'error');
      })
      .catch(() => {
        if (alive) setLoad('error');
      });
    return () => {
      alive = false;
    };
  }, [client, id, attempt]);

  const canUpdate = can(permissions, 'feed.update');
  const canArchive = can(permissions, 'feed.delete');
  const shown = detail ?? recipe;

  const rows = useMemo(() => {
    const req = shown?.requirement;
    if (!shown || !req) return null;
    const totals = { dm: shown.totals.dmKg, cp: shown.totals.cpKg, me: shown.totals.meMj, fat: 0, ndf: 0, adf: 0, tdn: 0, starch: 0, rdp: 0, rup: 0, calcium: 0, phosphorus: 0 };
    return fitRows(totals, [], { dm: { need: req.dmKg, max: null }, cp: { need: req.cpKg, max: null }, me: { need: req.meMj, max: null } }, bands);
  }, [shown, bands]);

  const askArchive = async () => {
    if (!recipe || archiveBusy.current) return;
    archiveBusy.current = true;
    setCheckingUsage(true);
    let found: RecipeUsage | null = null;
    try {
      const res = await client.get<unknown>(`/feed/concentrations/${encodeURIComponent(recipe.id)}/usage`);
      found = parseUsage(res.data);
    } catch {
      found = null;
    }
    setUsage(found);
    setCheckingUsage(false);
    archiveBusy.current = false;
    setArchiveOpen(true);
  };

  const usageText = (): string => {
    if (usage === null) return t('formulator.archive.usageUnknown');
    if (usage.names.length === 0) return '';
    const listed = usage.names.slice(0, USAGE_NAMES_MAX).join(', ');
    const rest = usage.names.length - USAGE_NAMES_MAX;
    const names = rest > 0 ? t('formulator.archive.more', { names: listed, count: format.numberSafe(rest) }) : listed;
    return [t('formulator.archive.inUse', { names }), usage.applied ? t('formulator.archive.applied') : ''].filter(Boolean).join(' ');
  };

  const doArchive = async () => {
    if (!recipe || archiveBusy.current) return;
    archiveBusy.current = true;
    setArchiving(true);
    try {
      await client.delete(`/feed/concentrations/${encodeURIComponent(recipe.id)}`);
      toast.show({ message: t('formulator.archive.done'), tone: 'success', bottomOffset: 90 });
      setArchiveOpen(false);
      onChanged();
      onClose();
    } catch {
      toast.show({ message: t('formulator.archive.failed'), tone: 'error', bottomOffset: 90 });
    } finally {
      archiveBusy.current = false;
      setArchiving(false);
    }
  };

  const money = (n: number) => format.moneySafe(n);
  const kg = (n: number, d = 2) => `${format.numberSafe(n, { fractionDigits: d })} ${t('formulator.unit.kg')}`;

  return (
    <>
      <SheetModal visible={recipe !== null} onRequestClose={onClose} scrollable={false} heightFraction={0.9} testID={testID}>
        <View style={{ flex: 1, gap: tokens.spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SheetTitle>{shown?.name ?? ''}</SheetTitle>
            </View>
            <IconButton icon="close" accessibilityLabel={t('picker.close')} variant="ghost" size="md" onPress={onClose} testID={`${testID}-close`} />
          </View>

          {shown ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.xs }}>
              <StatusBadge tone="info" label={t(RECIPE_KIND_LABEL[shown.kind])} />
              <StatusBadge
                tone={shown.finalized ? 'success' : 'neutral'}
                label={t(shown.finalized ? 'formulator.status.finalized' : 'formulator.status.draft')}
                testID={`${testID}-status`}
              />
              {shown.balanceScore !== null ? (
                <StatusBadge tone="neutral" label={t('formulator.row.score', { score: format.numberSafe(shown.balanceScore) })} />
              ) : null}
            </View>
          ) : null}

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}
            showsVerticalScrollIndicator={false}
            testID={`${testID}-body`}
          >
            {load === 'loading' ? (
              <SkeletonList rows={5} />
            ) : load === 'error' || !detail ? (
              <ErrorState kind="network" message={t('formulator.detail.loadFailed')} onRetry={() => setAttempt((n) => n + 1)} testID={`${testID}-error`} />
            ) : (
              <>
                {detail.kind === 'FEED_MIXTURE' ? (
                  <Text role="caption" color="mutedForeground" testID={`${testID}-target`}>
                    {detail.targetType === 'INDIVIDUAL'
                      ? t('formulator.detail.target.cow')
                      : detail.targetType === 'GROUP'
                        ? t('formulator.detail.target.group', { name: detail.groupName ?? '—' })
                        : t('formulator.detail.target.herd', {
                          weight: format.numberSafe(detail.targetWeightKg ?? 0),
                          milk: format.numberSafe(detail.targetMilkL ?? 0, { fractionDigits: 1 }),
                        })}
                  </Text>
                ) : null}
                {detail.kind === 'FEED_MIXTURE' && detail.targetType === 'GROUP' ? (
                  <GroupTargetNote
                    memberCount={detail.groupMemberCount}
                    removed={detail.groupRemoved}
                    warning={detail.mixedWarning}
                    testID={`${testID}-group`}
                  />
                ) : null}

                <View style={{ gap: tokens.spacing.sm }}>
                  <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                    {t('formulator.detail.totals')}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.md }}>
                    <Fact label={t('formulator.builder.asFed')} value={kg(detail.lines.reduce((a, l) => a + l.amountKg, 0))} />
                    <Fact label={t('formulator.builder.dm')} value={kg(detail.totals.dmKg)} />
                    <Fact label={t('formulator.builder.cost')} value={money(detail.totals.costTk)} />
                  </View>
                  {rows ? <FitGrid rows={rows} ids={['dm', 'cp', 'me']} testID={`${testID}-fit`} /> : null}
                </View>

                <View style={{ gap: tokens.spacing.xs }}>
                  <Text role="label" color="foreground" style={{ fontWeight: '700' }} accessibilityRole="header">
                    {t('formulator.detail.lines')}
                  </Text>
                  {detail.lines.map((line, i) => {
                    const amountText = format.numberSafe(line.amountKg, { fractionDigits: 2 });
                    const dmText = format.numberSafe(line.dmKg, { fractionDigits: 2 });
                    return (
                      <View
                        key={`${line.feedItemId ?? line.feedStockId ?? line.name}-${i}`}
                        accessible
                        accessibilityLabel={`${line.name}. ${t('formulator.detail.line', { amount: amountText, dm: dmText })}. ${t('formulator.detail.lineCost', { cost: money(line.costTk) })}`}
                        style={{ paddingVertical: tokens.spacing.xs + 2, gap: 2, borderBottomWidth: 1, borderBottomColor: colors.border }}
                      >
                        <Text role="body" color="foreground" style={{ fontWeight: '600' }}>
                          {line.name}
                        </Text>
                        <Text role="caption" color="mutedForeground">
                          {`${t('formulator.detail.line', { amount: amountText, dm: dmText })} · ${t('formulator.detail.lineCost', { cost: money(line.costTk) })}`}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </>
            )}
          </ScrollView>

          {shown && (canArchive || canUpdate) ? (
            <View testID={`${testID}-footer`} style={{ gap: tokens.spacing.sm, paddingTop: tokens.spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
              {canUpdate && !shown.finalized ? (
                <Button
                  label={t('formulator.finalize.open')}
                  variant="primary"
                  size="lg"
                  disabled={load !== 'ready'}
                  onPress={() => setFinalizeOpen(true)}
                  testID={`${testID}-finalize`}
                />
              ) : null}
              <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
                {canUpdate ? (
                  <View style={{ flex: 1, flexDirection: 'row' }}>
                    <Button label={t('formulator.edit.open')} variant="secondary" size="lg" grow disabled={load !== 'ready'} onPress={() => setEditOpen(true)} testID={`${testID}-edit`} />
                  </View>
                ) : null}
                {canArchive ? (
                  <View style={{ flex: 1, flexDirection: 'row' }}>
                    <Button label={t('formulator.archive.open')} variant="secondary" size="lg" grow loading={checkingUsage} onPress={() => void askArchive()} testID={`${testID}-archive`} />
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}
        </View>
      </SheetModal>

      {recipe && detail ? (
        <FinalizeSheet
          visible={finalizeOpen}
          recipe={detail}
          onClose={() => setFinalizeOpen(false)}
          onDone={() => {
            setFinalizeOpen(false);
            onChanged();
            onClose();
          }}
        />
      ) : null}

      <RecipeBuilderSheet
        visible={editOpen && detail !== null}
        recipe={detail}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          onChanged();
          setAttempt((n) => n + 1); // stay on the recipe and show what the server saved
        }}
        testID="formulator-editor"
      />

      <ConfirmSheet
        visible={archiveOpen}
        title={t(usage !== null && usage.names.length > 0 ? 'formulator.archive.titleInUse' : 'formulator.archive.title')}
        message={[usageText(), t('formulator.archive.message', { name: shown?.name ?? '' })].filter(Boolean).join('\n\n')}
        confirmLabel={t('formulator.archive.confirm')}
        tone="destructive"
        loading={archiving}
        onConfirm={() => void doArchive()}
        onCancel={() => setArchiveOpen(false)}
      />
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ minWidth: 96, gap: 2 }}>
      <Text role="caption" color="mutedForeground">
        {label}
      </Text>
      <Text role="title" color="foreground">
        {value}
      </Text>
    </View>
  );
}

interface FinalizeSheetProps {
  visible: boolean;
  recipe: RecipeDetail;
  onClose: () => void;
  onDone: () => void;
}

function FinalizeSheet({ visible, recipe, onClose, onDone }: FinalizeSheetProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { tokens, colors } = useTheme();
  const { client } = useAuth();
  const toast = useToast();
  const [check, setCheck] = useState<InventoryCheck | null>(null);
  const [state, setState] = useState<'checking' | 'ready' | 'error'>('checking');
  const [attempt, setAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [failed, setFailed] = useState(false);
  const keyRef = useRef<string>(newIdempotencyKey());
  const busy = useRef(false);

  // A new finalize attempt gets a new key; a retry after a failure inside the same open sheet reuses it.
  useEffect(() => {
    if (!visible) return;
    keyRef.current = newIdempotencyKey();
    busy.current = false;
    setSubmitting(false);
    setFailed(false);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setState('checking');
    client
      .get<unknown>(`/feed/concentrations/${encodeURIComponent(recipe.id)}/inventory-check`)
      .then((res) => {
        if (!alive) return;
        const parsed = parseInventoryCheck(res.data);
        setCheck(parsed);
        setState(parsed ? 'ready' : 'error');
      })
      .catch(() => {
        if (alive) setState('error');
      });
    return () => {
      alive = false;
    };
  }, [client, recipe.id, visible, attempt]);

  const confirm = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setSubmitting(true);
    setFailed(false);
    try {
      await client.post(`/feed/concentrations/${encodeURIComponent(recipe.id)}/finalize`, {}, { headers: { 'Idempotency-Key': keyRef.current } });
      toast.show({ message: t('formulator.finalize.done'), tone: 'success', bottomOffset: 90 });
      onDone();
    } catch {
      setFailed(true);
      busy.current = false;
      setSubmitting(false);
      setAttempt((n) => n + 1); // the stock may have changed: look again
    }
  }, [client, recipe.id, toast, t, onDone]);

  const short = check !== null && (check.shortfalls.length > 0 || check.missing.length > 0);

  return (
    <SheetModal visible={visible} onRequestClose={onClose} dismissable={!submitting} testID="formulator-finalize">
      <SheetTitle>{t('formulator.finalize.title')}</SheetTitle>
      <Text role="body" color="mutedForeground">
        {t(recipe.kind === 'CONCENTRATE_TEMPLATE' ? 'formulator.finalize.messageMixer' : 'formulator.finalize.messageTmr')}
      </Text>
      <View style={{ gap: tokens.spacing.xs }}>
        {state === 'checking' ? (
          <SkeletonGroup testID="formulator-finalize-checking">
            <View style={{ gap: tokens.spacing.sm }}>
              <SkeletonBlock height={14} />
              <SkeletonBlock width="60%" height={14} />
            </View>
          </SkeletonGroup>
        ) : state === 'error' ? (
          <>
            <Text role="body" color="destructiveText" testID="formulator-finalize-check-error">
              {t('formulator.finalize.checkFailed')}
            </Text>
            <Button label={t('common.retry')} variant="secondary" size="md" fullWidth={false} onPress={() => setAttempt((n) => n + 1)} />
          </>
        ) : short && check ? (
          <View
            testID="formulator-finalize-short"
            style={{ gap: tokens.spacing.xs, borderWidth: 1, borderColor: colors.border, borderRadius: tokens.radius.md, padding: tokens.spacing.sm }}
          >
            <Text role="label" color="destructiveText" style={{ fontWeight: '700' }} accessibilityRole="header">
              {t('formulator.finalize.short')}
            </Text>
            {check.shortfalls.map((s) => (
              <Text key={s.name} role="body" color="foreground">
                {t('formulator.finalize.shortLine', {
                  name: s.name,
                  needed: format.numberSafe(s.neededKg, { fractionDigits: 2 }),
                  available: format.numberSafe(s.availableKg, { fractionDigits: 2 }),
                })}
              </Text>
            ))}
            {check.missing.map((name) => (
              <Text key={`m-${name}`} role="body" color="foreground">
                {t('formulator.finalize.missingLine', { name })}
              </Text>
            ))}
          </View>
        ) : (
          <Text role="body" color="primaryText" testID="formulator-finalize-enough">
            {t('formulator.finalize.enough')}
          </Text>
        )}
        {failed ? (
          <Text role="label" color="destructiveText" testID="formulator-finalize-failed">
            {t('formulator.finalize.failed')}
          </Text>
        ) : null}
      </View>
      <View style={{ gap: tokens.spacing.md }}>
        <Button
          label={t('formulator.finalize.confirm')}
          variant="primary"
          size="lg"
          loading={submitting}
          disabled={state !== 'ready' || !check?.canFinalize}
          onPress={() => void confirm()}
          testID="formulator-finalize-confirm"
        />
        <Button label={t('common.cancel')} variant="secondary" size="lg" disabled={submitting} onPress={onClose} testID="formulator-finalize-cancel" />
      </View>
    </SheetModal>
  );
}
