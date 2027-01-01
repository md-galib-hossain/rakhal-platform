/** "Plans": the health plans list with New, Start course, Edit and Archive. The kind filter sits behind the filter icon. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider.tsx';
import { Button } from '../../components/actions/Button.tsx';
import { SkeletonList } from '../../components/display/Skeleton.tsx';
import { ConfirmSheet } from '../../components/feedback/ConfirmSheet.tsx';
import { EmptyState, ErrorState } from '../../components/feedback/StateMessage.tsx';
import { useToast } from '../../components/feedback/Toast.tsx';
import { Chip, ChipGroup } from '../../components/forms/Chip.tsx';
import { PressableSurface } from '../../components/internal/PressableSurface.tsx';
import { Text } from '../../components/primitives/Text.tsx';
import { useFormat } from '../../i18n/useFormat.ts';
import { can } from '../../permissions/can.ts';
import { useLocale } from '../../providers/LocaleProvider.tsx';
import { useTheme } from '../../providers/ThemeProvider.tsx';
import { useWriteError } from '../action-common.tsx';
import { HealthSheetFrame } from '../HealthSheetFrame.tsx';
import type { TabView } from '../tab-view.ts';
import { ApplyPlanSheet } from './ApplyPlanSheet.tsx';
import { PlanDetailSheet } from './PlanDetailSheet.tsx';
import { PlanFormSheet } from './PlanFormSheet.tsx';
import { CATEGORY_KEYS, KIND_KEYS, PLAN_KINDS, type HealthPlan, type PlanKindFilter } from './plans-model.ts';
import { useHealthPlans } from './useHealthPlans.ts';
import { useToolbarSearch } from '../../components/actions/ListToolbar.tsx';

/** One sheet at a time: a second modal over the detail would stack two backdrops. */
type Open = { mode: 'detail' | 'apply' | 'edit' | 'delete'; plan: HealthPlan } | { mode: 'create' } | null;

export function usePlansTab({ active, onChanged }: { active: boolean; onChanged: () => void }): TabView {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client, permissions } = useAuth();
  const toast = useToast();
  const writeError = useWriteError();

  const [kind, setKind] = useState<PlanKindFilter>('ALL');
  const [localSearch, setLocalSearch] = useState('');
  const [search, setSearch] = useState('');
  const searchState = useToolbarSearch();
  const [open, setOpen] = useState<Open>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [opened, setOpened] = useState(active);
  if (active && !opened) setOpened(true);

  const data = useHealthPlans(kind, search, opened);
  const canCreate = can(permissions, 'healthcare.create');
  const canUpdate = can(permissions, 'healthcare.update');
  const canDelete = can(permissions, 'healthcare.delete');

  useEffect(() => {
    const timer = setTimeout(() => setSearch(localSearch.trim()), 250);
    return () => clearTimeout(timer);
  }, [localSearch]);

  // One retry for the page: the list, and the badges and hold line that failed with it.
  const retry = () => {
    data.reload();
    onChanged();
  };

  const saved = (message: string) => {
    setOpen(null);
    toast.show({ message, tone: 'success', bottomOffset: 90 });
    data.refresh();
    onChanged();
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

  let empty: ReactNode = null;
  if (data.load === 'loading') {
    empty = (
      <View style={{ paddingHorizontal: tokens.spacing.md }} testID="plans-loading">
        <SkeletonList rows={5} variant="card" />
      </View>
    );
  } else if (data.load === 'offline') {
    empty = <ErrorState kind="network" message={t('healthPlans.offline')} onRetry={retry} testID="plans-offline" />;
  } else if (data.load === 'error') {
    empty = <ErrorState kind="generic" onRetry={retry} testID="plans-error" />;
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

  const body = (
    <FlatList
      testID="plans-list"
      data={showItems ? data.items : []}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <View style={{ paddingHorizontal: tokens.spacing.md, paddingBottom: tokens.spacing.sm }}>{row(item)}</View>}
      ListFooterComponent={
        showItems ? (
          data.loadingMore ? (
            <ActivityIndicator color={colors.primary} testID="plans-loading-more" accessibilityLabel={t('a11y.loading')} />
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
      contentContainerStyle={{ paddingTop: tokens.spacing.md, paddingBottom: tokens.spacing.md, flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={data.refreshing} onRefresh={data.refresh} tintColor={colors.primary} />}
    />
  );

  const sheets = (
    <>
      <HealthSheetFrame visible={filterOpen} title={t('healthPlans.kind.label')} onClose={() => setFilterOpen(false)} testID="plans-filters">
        <ChipGroup accessibilityLabel={t('healthPlans.kind.label')}>
          {PLAN_KINDS.map((key) => (
            <Chip
              key={key}
              label={t(KIND_KEYS[key])}
              selected={kind === key}
              onPress={() => {
                setKind(key);
                setFilterOpen(false);
              }}
              testID={`plans-kind-${key}`}
            />
          ))}
        </ChipGroup>
      </HealthSheetFrame>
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
    </>
  );

  return {
    toolbar: {
      search: {
        state: searchState,
        value: localSearch,
        onChange: (text) => {
          setLocalSearch(text);
          if (!text.trim()) setSearch('');
        },
        onClear: () => {
          setLocalSearch('');
          setSearch('');
        },
        placeholder: t('healthPlans.search'),
        label: t('healthPlans.search'),
        testID: 'plans-search',
      },
      actions: [
        { icon: 'filter', label: t('healthPlans.kind.label'), testID: 'plans-filter', onPress: () => setFilterOpen(true), active: kind !== 'ALL' },
        canCreate && { icon: 'add', label: t('healthPlans.new'), testID: 'plans-add', onPress: () => setOpen({ mode: 'create' }) },
      ],
    },
    body,
    sheets,
  };
}
