/** Follow-up reminder rules: on/off and day offset per rule, one Save, and a reset to the defaults. Online only. */
import { ApiError } from '@rakhal/api-client';
import { useCallback, useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { ButtonPair, Feedback, SettingsSheetFrame, type LoadState } from './SettingsSheetFrame.tsx';
import {
  changedRules,
  defaultEdits,
  effectiveRule,
  isAtDefault,
  parseRules,
  ruleLabelKey,
  type FollowUpRule,
  type RuleEdit,
  type RuleEdits,
} from './settings-model.ts';

const PATH = '/settings/follow-up-rules';

export function FollowUpsSheet({ onClose }: { onClose: () => void }) {
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { client, permissions } = useAuth();
  const canEdit = can(permissions, 'settings.update');
  const [load, setLoad] = useState<LoadState>('loading');
  const [rules, setRules] = useState<FollowUpRule[]>([]);
  const [edits, setEdits] = useState<RuleEdits>({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const fetchRules = useCallback(async () => {
    setLoad('loading');
    try {
      const res = await client.get<unknown>(PATH);
      setRules(parseRules(res.data));
      setLoad('ready');
    } catch {
      setLoad('error');
    }
  }, [client]);

  useEffect(() => {
    void fetchRules();
  }, [fetchRules]);

  const updates = changedRules(rules, edits);

  function patch(ruleKey: string, next: RuleEdit) {
    setFeedback(null);
    setEdits((prev) => ({ ...prev, [ruleKey]: { ...prev[ruleKey], ...next } }));
  }

  function reset() {
    setEdits(defaultEdits(rules));
    setFeedback({ ok: true, message: t('followUps.resetStaged') });
  }

  async function save() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await client.put<unknown>(PATH, { rules: updates });
      setRules(parseRules(res.data));
      setEdits({});
      setFeedback({ ok: true, message: t('followUps.saved') });
    } catch (error) {
      // A refused request says why (subscription, validation): show the server's reason.
      const reason = error instanceof ApiError && error.status < 500 ? error.message : t('settings.saveFailed');
      setFeedback({ ok: false, message: reason });
    } finally {
      setSaving(false);
    }
  }

  const footer = (
    <View style={{ gap: tokens.spacing.sm }}>
      {feedback ? <Feedback ok={feedback.ok} message={feedback.message} /> : null}
      {canEdit ? (
        <ButtonPair>
          <Button
            label={t('settings.resetDefault')}
            variant="secondary"
            size="lg"
            grow
            onPress={reset}
            disabled={saving || load !== 'ready' || isAtDefault(rules, edits)}
            testID="followups-reset"
          />
          <Button
            label={t('followUps.save')}
            grow
            onPress={() => void save()}
            loading={saving}
            disabled={updates.length === 0}
            testID="followups-save"
          />
        </ButtonPair>
      ) : null}
      <Button label={t('common.close')} variant="ghost" onPress={onClose} disabled={saving} testID="followups-close" />
    </View>
  );

  return (
    <SettingsSheetFrame
      testID="followups-sheet"
      title={t('followUps.title')}
      onClose={onClose}
      busy={saving}
      load={load}
      onRetry={() => void fetchRules()}
      footer={footer}
    >
      <Text role="caption" color="mutedForeground">
        {canEdit ? t('followUps.description') : t('followUps.readOnly')}
      </Text>
      {rules.map((rule) => {
        const now = effectiveRule(rule, edits[rule.ruleKey]);
        const key = ruleLabelKey(rule.ruleKey);
        const title = key ? t(key) : rule.title;
        const decimals = Number.isInteger(rule.defaultOffsetDays) ? 0 : 1;
        return (
          <Card key={rule.ruleKey} padding="md" style={{ gap: tokens.spacing.sm }}>
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.spacing.sm, minHeight: tokens.touchTarget.min }}
            >
              <Text role="label" style={{ flex: 1 }}>
                {title}
              </Text>
              {/* The word carries the state as well as the switch colour. */}
              <Text role="caption" color="mutedForeground">
                {now.enabled ? t('followUps.on') : t('followUps.off')}
              </Text>
              <Switch
                testID={`followup-switch-${rule.ruleKey}`}
                accessibilityLabel={title}
                value={now.enabled}
                disabled={!canEdit || saving}
                onValueChange={(enabled) => patch(rule.ruleKey, { enabled })}
                thumbColor={colors.card}
                trackColor={{ true: colors.primary, false: colors.inputBorder }}
              />
            </View>
            {rule.defaultOffsetDays !== null && now.enabled ? (
              <StepperField
                testID={`followup-days-${rule.ruleKey}`}
                label={t('followUps.daysLabel')}
                value={now.offsetDays}
                onChange={(offsetDays) => patch(rule.ruleKey, { offsetDays })}
                step={decimals === 0 ? 1 : 0.5}
                decimals={decimals}
                max={400}
                disabled={!canEdit || saving}
                hint={t('followUps.defaultHint', {
                  days: format.numberSafe(rule.defaultOffsetDays, { fractionDigits: decimals }),
                })}
              />
            ) : null}
          </Card>
        );
      })}
    </SettingsSheetFrame>
  );
}
