/**
 * Health plans page (More > Health plans). List anatomy of Healthcare / Tasks: one sticky block with the title row and
 * "New plan", search and kind chips, the soft fog under it; infinite scroll. ADR-007: no shadows.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { SkeletonList } from '../../components/display/Skeleton.tsx';
import { ConfirmSheet } from '../../components/feedback/ConfirmSheet.tsx';
import { EmptyState, ErrorState } from '../../components/feedback/StateMessage.tsx';
import { useToast } from '../../components/feedback/Toast.tsx';
import { FilterChips } from '../../components/forms/FilterChips.tsx';
import { SearchField } from '../../components/forms/SearchField.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { TABS } from '../../navigation/nav-config.ts';
import { can } from '../../permissions/can.ts';
import { PermissionGate } from '../../permissions/PermissionGate.tsx';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { useWriteError } from '../action-common.tsx';
import { ApplyPlanSheet } from './ApplyPlanSheet.tsx';
import { PlanDetailSheet } from './PlanDetailSheet.tsx';
import { PlanFormSheet } from './PlanFormSheet.tsx';
import { CATEGORY_KEYS, KIND_KEYS, PLAN_KINDS, type HealthPlan, type PlanKindFilter } from './plans-model.ts';
import { useHealthPlans } from './useHealthPlans.ts';

const FOG_HEIGHT = 16;
const PERMISSION = TABS.find((tab) => tab.key === 'healthPlans')?.permission ?? 'healthcare.read';

/** One sheet at a time: a second modal over the detail would stack two backdrops. */
type Open = { mode: 'detail' | 'apply' | 'edit' | 'delete'; plan: HealthPlan } | { mode: 'create' } | null;

export function HealthPlansScreen() {
  return (
    <PermissionGate permission={PERMISSION}>
      <HealthPlansContent />
    </PermissionGate>
  );
}

function HealthPlansContent() {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const toast = useToast();
  const writeError = useWriteError();

  const [kind, setKind] = useState<PlanKindFilter>('ALL');
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);

  const data = useHealthPlans(kind, search);
  const canCreate = can(permissions, 'healthcare.create');
  const canUpdate = can(permissions, 'healthcare.update');
  const canDelete = can(permissions, 'healthcare.delete');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  const saved = (message: string) => {
    setOpen(null);
    toast.show({ message, tone: 'success', bottomOffset: 90 });
    data.refresh();
  };

  const remove = async (plan: HealthPlan) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await client.delete(`/health/plans/${encodeURIComponent(plan.id)}`);
      saved(t('healthPlans.deleted'));
    } catch (error) {
      setOpen(null);
      toast.show({ message: writeError(error), tone: 'error', bottomOffset: 90 });
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const showItems = data.load === 'ready' && data.items.length > 0;

  const controls = (
    <View style={{ backgroundColor: colors.card }} testID="plans-sticky-controls">
      <View style={{ gap: tokens.spacing.sm, paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.xs, paddingBottom: tokens.spacing.sm }}>
        {/* Wraps so the button drops under the title at large font instead of breaking the word. */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: tokens.spacing.sm }}>
          <Text role="title" weight="semibold" accessibilityRole="header" style={{ flexShrink: 0, maxWidth: '100%' }}>
            {t('nav.healthPlans')}
          </Text>
          {canCreate ? (
            <Button
              label={t('healthPlans.new')}
              leadingIcon="plus"
              variant="primary"
              size="md"
              fullWidth={false}
              onPress={() => setOpen({ mode: 'create' })}
              testID="plans-add"
            />
          ) : null}
        </View>
        <SearchField
          value={localSearch}
          onChangeText={(text) => {
            setLocalSearch(text);
            if (!text.trim()) setSearch('');
          }}
          placeholder={t('healthPlans.search')}
          testID="plans-search"
        />
        <FilterChips
          options={PLAN_KINDS.map((key) => ({ key, label: t(KIND_KEYS[key]), testID: `plans-kind-${key}` }))}
          selected={kind}
          onSelect={setKind}
          accessibilityLabel={t('healthPlans.kind.label')}
        />
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT, zIndex: 10 }}>
        <Svg width="100%" height={FOG_HEIGHT}>
          <Defs>
            <LinearGradient id="plansStickyFog" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
              <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height={FOG_HEIGHT} fill="url(#plansStickyFog)" />
        </Svg>
      </View>
    </View>
  );

  let empty: ReactNode = null;
  if (data.load === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: tokens.spacing.sm }} testID="plans-loading">
        <SkeletonList rows={5} variant="card" />
      </View>
    );
  } else if (data.load === 'offline') {
    empty = <ErrorState kind="network" message={t('healthPlans.offline')} onRetry={data.reload} testID="plans-offline" />;
  } else if (data.load === 'error') {
    empty = <ErrorState kind="generic" onRetry={data.reload} testID="plans-error" />;
  } else if (data.items.length === 0) {
    empty =
      search !== '' || kind !== 'ALL' ? (
        <EmptyState testID="plans-empty-filtered" title={t('healthPlans.emptyFiltered')} />
      ) : (
        <EmptyState testID="plans-empty" title={t('healthPlans.empty')} description={t('healthPlans.emptyMessage')} />
      );
  }

  const row = (plan: HealthPlan) => {
    const facts = [
      ...(plan.deleted ? [t('healthPlans.deletedTag')] : []),
      t(CATEGORY_KEYS[plan.category]),
      t('healthPlans.row.steps', { count: format.numberSafe(plan.steps.length) }),
      t('healthPlans.row.running', { count: format.numberSafe(plan.inProgress) }),
    ];
    return (
      <PressableSurface
        onPress={() => setOpen({ mode: 'detail', plan })}
        accessibilityRole="button"
        accessibilityLabel={[plan.name, ...facts].join(', ')}
        pressedStyle="overlay"
        testID={`plan-row-${plan.id}`}
        style={{
          minHeight: tokens.touchTarget.min,
          gap: tokens.spacing.xs,
          padding: tokens.spacing.md,
          borderRadius: tokens.radius.lg,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
        }}
      >
        <Text role="body" weight="semibold">
          {plan.name}
        </Text>
        <Text role="caption" color="mutedForeground">
          {facts.join(' · ')}
        </Text>
      </PressableSurface>
    );
  };

  const current = open && open.mode !== 'create' ? open.plan : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-health-plans">
      <FlatList
        testID="plans-list"
        data={[null, ...(showItems ? data.items : [])]}
        keyExtractor={(item) => item?.id ?? 'controls'}
        renderItem={({ item, index }) =>
          item === null ? (
            controls
          ) : (
            // The first card starts below the fog that hangs under the sticky controls.
            <View style={{ paddingHorizontal: tokens.spacing.md, paddingTop: index === 1 ? tokens.spacing.sm : 0, paddingBottom: tokens.spacing.sm }}>
              {row(item)}
            </View>
          )
        }
        stickyHeaderIndices={[0]}
        ListFooterComponent={
          showItems ? (
            data.loadingMore ? (
              <ActivityIndicator color={colors.primary} testID="plans-loading-more" />
            ) : data.moreFailed ? (
              <View style={{ alignItems: 'center', gap: tokens.spacing.xs, padding: tokens.spacing.md }}>
                <Text role="caption" color="destructiveText">
                  {t('healthPlans.loadMoreFailed')}
                </Text>
                <Button label={t('common.retry')} variant="secondary" fullWidth={false} onPress={data.loadMore} testID="plans-more-retry" />
              </View>
            ) : undefined
          ) : (
            <>{empty}</>
          )
        }
        ListFooterComponentStyle={{ flexGrow: 1 }}
        onEndReached={() => {
          if (showItems && data.hasMore && !data.moreFailed) data.loadMore();
        }}
        onEndReachedThreshold={0.6}
        contentContainerStyle={{ paddingBottom: tokens.spacing.md, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
      />

      {open?.mode === 'detail' && current ? (
        <PlanDetailSheet
          plan={current}
          onClose={() => setOpen(null)}
          onApply={canUpdate && !current.deleted && current.steps.length > 0 ? () => setOpen({ mode: 'apply', plan: current }) : undefined}
          onEdit={canUpdate && !current.deleted ? () => setOpen({ mode: 'edit', plan: current }) : undefined}
          onDelete={canDelete && !current.deleted ? () => setOpen({ mode: 'delete', plan: current }) : undefined}
        />
      ) : null}
      {open?.mode === 'create' || open?.mode === 'edit' ? <PlanFormSheet plan={current} onClose={() => setOpen(null)} onSaved={saved} /> : null}
      {open?.mode === 'apply' && current ? <ApplyPlanSheet plan={current} onClose={() => setOpen(null)} onApplied={saved} /> : null}
      <ConfirmSheet
        visible={open?.mode === 'delete'}
        title={t('healthPlans.deleteTitle')}
        message={t('healthPlans.deleteMessage', { name: current?.name ?? '' })}
        confirmLabel={t('healthPlans.delete')}
        tone="destructive"
        loading={deleting}
        onConfirm={() => {
          if (current) void remove(current);
        }}
        onCancel={() => setOpen(null)}
      />
    </View>
  );
}
