/**
 * Healthcare: one screen, three tabs (Sick animals, Medicine work, Plans). The fixed block holds the open tab's icon
 * herd cards, its icon toolbar and the tab chips; each tab brings its own list and sheets. No titles on the page; the
 * month figures sit behind the Healthy card. ADR-007: no shadows.
 */
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ListToolbar } from '../components/actions/ListToolbar.tsx';
import { useToast } from '../components/feedback/Toast.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { TABS } from '../navigation/nav-config.ts';
import { PermissionGate } from '../permissions/PermissionGate.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { HealthCards } from './HealthCards.tsx';
import { usePlansTab } from './plans/usePlansTab.tsx';
import type { HealthTab } from './tab-view.ts';
import { useHealthSummary } from './useHealthSummary.ts';
import { useSickTab } from './useSickTab.tsx';
import { useWorkTab } from './useWorkTab.tsx';

const FOG_HEIGHT = 12;
const HEALTH_PERMISSION = TABS.find((tab) => tab.key === 'health')?.permission ?? 'healthcare.read';

export interface HealthScreenProps {
  /** A link that asks for a tab (the old Health plans route). */
  requestedTab?: HealthTab;
  /** The request was applied: the route drops it, so it does not stick. */
  onTabTaken?: () => void;
}

export function HealthScreen(props: HealthScreenProps) {
  return (
    <PermissionGate permission={HEALTH_PERMISSION}>
      <HealthContent {...props} />
    </PermissionGate>
  );
}

function HealthContent({ requestedTab, onTabTaken }: HealthScreenProps) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const toast = useToast();
  const [tab, setTab] = useState<HealthTab>(requestedTab ?? 'sick');

  useEffect(() => {
    if (!requestedTab) return;
    setTab(requestedTab);
    onTabTaken?.();
  }, [requestedTab, onTabTaken]);

  const notice = useCallback((message: string) => toast.show({ message, tone: 'success', bottomOffset: 90 }), [toast]);
  const summary = useHealthSummary();
  const sick = useSickTab({ summary, notice });
  const changed = () => {
    summary.reload();
    sick.refresh();
  };
  const work = useWorkTab({ active: tab === 'work', onChanged: changed, notice });
  const plans = usePlansTab({ active: tab === 'plans', onChanged: changed });
  const view = tab === 'sick' ? sick.view : tab === 'work' ? work : plans;

  const badge = (n: number | undefined) => (n ? format.numberSafe(n) : undefined);

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }} testID="screen-health">
      <View style={{ backgroundColor: colors.card, zIndex: 10 }} testID="health-sticky-controls">
        <View
          style={{
            gap: tokens.spacing.sm,
            paddingHorizontal: tokens.spacing.md,
            paddingTop: tokens.spacing.xs,
            paddingBottom: tokens.spacing.sm,
          }}
        >
          <HealthCards
            summary={summary.data}
            onHealthy={sick.openHerd}
            onSick={() => setTab('sick')}
            onDue={() => setTab('work')}
            onHeld={sick.openHeld}
          />
          {/* Keyed: each tab has its own search and open state. */}
          <ListToolbar key={tab} {...view.toolbar} />
          <FilterChips
            options={[
              { key: 'sick' as const, label: t('health.tab.sick'), count: badge(summary.data?.sickAnimals), testID: 'health-tab-sick' },
              { key: 'work' as const, label: t('health.tab.work'), count: badge(summary.data?.workDue), testID: 'health-tab-work' },
              { key: 'plans' as const, label: t('health.tab.plans'), testID: 'health-tab-plans' },
            ]}
            selected={tab}
            onSelect={(next) => {
              setTab(next);
              summary.reload();
            }}
            accessibilityLabel={t('health.tab.label')}
          />
        </View>
        <View pointerEvents="none" style={{ position: 'absolute', bottom: -FOG_HEIGHT, left: 0, right: 0, height: FOG_HEIGHT }}>
          <Svg width="100%" height={FOG_HEIGHT}>
            <Defs>
              <LinearGradient id="healthStickyFog" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.card} stopOpacity={1} />
                <Stop offset="1" stopColor={colors.card} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height={FOG_HEIGHT} fill="url(#healthStickyFog)" />
          </Svg>
        </View>
      </View>
      <View style={{ flex: 1 }}>{view.body}</View>
      {sick.view.sheets}
      {work.sheets}
      {plans.sheets}
    </View>
  );
}
