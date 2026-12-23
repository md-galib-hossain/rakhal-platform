/**
 * W1: what a group-targeted recipe is scored against, in words. "Average of N animals" while the group is fine, a
 * "group removed" note when it was deleted, and the mixed-group warning when the average ration may underfeed the
 * hungriest members. The warning starts with the word "Warning" (never colour alone) and never blocks saving or feeding.
 */
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import type { MixedGroupWarning } from './formulator-model.ts';

export function GroupTargetNote({
  memberCount,
  removed,
  warning,
  testID,
}: {
  memberCount: number | null;
  removed: boolean;
  warning: MixedGroupWarning | null;
  testID?: string;
}) {
  const { t } = useLocale();
  if (removed) {
    return (
      <Text role="caption" color="destructiveText" accessibilityRole="alert" testID={testID ? `${testID}-removed` : undefined}>
        {t('formulator.group.removed')}
      </Text>
    );
  }
  return (
    <>
      {memberCount !== null ? (
        <Text role="caption" color="mutedForeground" testID={testID ? `${testID}-average` : undefined}>
          {t('formulator.group.average', { count: memberCount })}
        </Text>
      ) : null}
      {warning ? (
        <Text role="caption" color="warningText" testID={testID ? `${testID}-mixed` : undefined}>
          {t('formulator.group.mixed', {
            pct: warning.maxOverMeanPct,
            nutrient: t(`formulator.group.nutrient.${warning.nutrient}` as const),
            count: warning.underfedMembers,
            total: warning.memberCount,
          })}
        </Text>
      ) : null}
    </>
  );
}
