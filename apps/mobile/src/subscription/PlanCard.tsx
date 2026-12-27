/**
 * One plan in the swipeable row: name, every feature row marked included or not (icon plus strike-through, never
 * colour alone), then the price buttons pinned to the bottom so the cards line up. Flat fills, no shadows (ADR-007).
 */
import { View } from 'react-native';
import { Glyph } from '../components/internal/Glyph.tsx';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { radius, spacing, touchTarget, type AnyColorName } from '../theme/tokens.ts';
import { FEATURE_ROWS, hasRow, isFree, yearlySaving, type Period, type Plan, type PlanAction } from './subscription-model.ts';

export type CardTone = 'plain' | 'brand' | 'deep';

interface ToneLook {
  fill: AnyColorName;
  text: AnyColorName;
  border: AnyColorName;
  /** The solid (yearly) button. */
  solid: AnyColorName;
  solidText: AnyColorName;
}

const TONES: Readonly<Record<CardTone, ToneLook>> = {
  plain: { fill: 'card', text: 'foreground', border: 'inputBorder', solid: 'primary', solidText: 'primaryForeground' },
  brand: { fill: 'primary', text: 'primaryForeground', border: 'primaryForeground', solid: 'card', solidText: 'foreground' },
  deep: { fill: 'sidebar', text: 'sidebarForeground', border: 'sidebarForeground', solid: 'card', solidText: 'foreground' },
};

export interface PlanCardProps {
  plan: Plan;
  tone: CardTone;
  width: number;
  current: boolean;
  action: PlanAction;
  /** Short line above the buttons (trial end, what the button will do). */
  note?: string;
  /** False for members who may not change the plan: no buttons. */
  canManage: boolean;
  onChoose: (period: Period) => void;
}

export function PlanCard({ plan, tone, width, current, action, note, canManage, onChoose }: PlanCardProps) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const look = TONES[tone];
  const free = isFree(plan);
  const saving = yearlySaving(plan);
  const id = `plan-${plan.name.toLowerCase()}`;

  const limits = [
    plan.maxCattle === null ? t('billing.limit.cattleUnlimited') : t('billing.limit.cattle', { count: format.number(plan.maxCattle) }),
    plan.maxMembers === null ? t('billing.limit.membersUnlimited') : t('billing.limit.members', { count: format.number(plan.maxMembers) }),
  ];

  function priceButton(period: Period, solid: boolean) {
    const yearly = period === 'YEARLY';
    const title = t(yearly ? 'billing.yearlyPlan' : 'billing.monthlyPlan');
    const price = yearly
      ? t('billing.perYear', { price: format.money(plan.yearlyPrice ?? plan.monthlyPrice * 12) })
      : t('billing.perMonth', { price: format.money(plan.monthlyPrice) });
    const save = yearly && saving > 0 ? t('billing.save', { percent: format.number(saving) }) : null;
    const text = solid ? look.solidText : look.text;
    return (
      <PressableSurface
        accessibilityRole="button"
        accessibilityLabel={[plan.name, title, price, save].filter(Boolean).join(', ')}
        pressedStyle="overlay"
        onPress={() => onChoose(period)}
        testID={`${id}-${period.toLowerCase()}`}
        style={{
          minHeight: touchTarget.primary,
          alignItems: 'center',
          justifyContent: 'center',
          paddingVertical: spacing.sm,
          paddingHorizontal: spacing.md,
          borderRadius: radius.lg,
          borderWidth: 1,
          borderColor: colors[solid ? look.solid : look.border],
          backgroundColor: solid ? colors[look.solid] : 'transparent',
        }}
      >
        <Text role="caption" color={text}>
          {title}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
          <Text role="title" color={text}>
            {price}
          </Text>
          {save ? (
            <View style={{ backgroundColor: colors.warning, borderRadius: radius.sm, paddingHorizontal: spacing.sm }}>
              <Text role="label" color="warningForeground">
                {save}
              </Text>
            </View>
          ) : null}
        </View>
      </PressableSurface>
    );
  }

  return (
    <View
      testID={id}
      style={{
        width,
        padding: spacing.xl,
        gap: spacing.md,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors[tone === 'plain' ? 'inputBorder' : look.fill],
        backgroundColor: colors[look.fill],
      }}
    >
      <View style={{ gap: spacing.xs }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
          <Text role="label" color={look.text}>
            {t('common.appName')}
          </Text>
          {current ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <Glyph name="check" size={16} color={look.text} />
              <Text role="label" color={look.text} testID={`${id}-current`}>
                {t('billing.currentPlan')}
              </Text>
            </View>
          ) : null}
        </View>
        <Text role="stat" color={look.text} accessibilityRole="header">
          {plan.name}
        </Text>
      </View>

      <View style={{ gap: spacing.sm }}>
        {limits.map((limit) => (
          <View key={limit} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <Glyph name="check" size={20} color={look.text} />
            <Text color={look.text} style={{ flex: 1 }}>
              {limit}
            </Text>
          </View>
        ))}
        {FEATURE_ROWS.map((row) => {
          const included = hasRow(plan, row);
          return (
            <View
              key={row.key}
              accessible
              accessibilityLabel={t(included ? 'billing.included' : 'billing.notIncluded', { feature: t(row.key) })}
              testID={`${id}-${row.features[0]}-${included ? 'yes' : 'no'}`}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}
            >
              <Glyph name={included ? 'check' : 'close'} size={20} color={look.text} />
              <Text color={look.text} style={{ flex: 1, textDecorationLine: included ? 'none' : 'line-through' }}>
                {t(row.key)}
              </Text>
            </View>
          );
        })}
      </View>

      <View style={{ flexGrow: 1 }} />

      {note ? (
        <Text role="caption" color={look.text} style={{ textAlign: 'center' }}>
          {note}
        </Text>
      ) : null}
      {!canManage || action === 'none' ? null : free ? (
        <PressableSurface
          accessibilityRole="button"
          accessibilityLabel={`${plan.name}, ${t('billing.chooseFree')}`}
          pressedStyle="overlay"
          onPress={() => onChoose('MONTHLY')}
          testID={`${id}-choose`}
          style={{
            minHeight: touchTarget.primary,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: spacing.md,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: colors[look.border],
          }}
        >
          <Text role="title" color={look.text}>
            {t('billing.chooseFree')}
          </Text>
        </PressableSurface>
      ) : (
        <View style={{ gap: spacing.md }}>
          {priceButton('MONTHLY', false)}
          {priceButton('YEARLY', true)}
        </View>
      )}
    </View>
  );
}
