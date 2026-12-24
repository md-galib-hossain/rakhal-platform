/**
 * Create or edit a farm's own protocol template (web `protocol-form-dialog.tsx`). Once something is typed, the back
 * button and a backdrop tap no longer close the sheet, so a long step list is not lost by accident; Cancel does.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, ScrollView, Switch, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Skeleton } from '../components/display/Skeleton.tsx';
import { FilterChips } from '../components/forms/FilterChips.tsx';
import { StepperField } from '../components/forms/StepperField.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import type { MessageKey } from '../i18n/messages.ts';
import { useFormat } from '../i18n/useFormat.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { touchTarget } from '../theme/tokens.ts';
import {
  STEP_TYPES,
  draftFrom,
  isDraftValid,
  newStep,
  toProtocolBody,
  type DraftStep,
  type ProtocolDraft,
  type StepType,
} from './protocol-model.ts';
import { useWrite } from './ProtocolSheets.tsx';

const TYPE_LABEL: Record<StepType, MessageKey> = {
  GNRH: 'repro.proto.stepType.gnrh',
  PGF2ALPHA: 'repro.proto.stepType.pgf2alpha',
  CIDR_INSERT: 'repro.proto.stepType.cidrInsert',
  CIDR_REMOVE: 'repro.proto.stepType.cidrRemove',
  AI: 'repro.proto.stepType.ai',
  PREGNANCY_CHECK: 'repro.proto.stepType.pregnancyCheck',
  OTHER: 'repro.proto.stepType.other',
};

export function ProtocolFormSheet({
  protocolId,
  onClose,
  onSaved,
}: {
  /** null = create. */
  protocolId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useLocale();
  const format = useFormat();
  const { colors, tokens } = useTheme();
  const { client } = useAuth();
  const { busy, run } = useWrite();

  const [draft, setDraft] = useState<ProtocolDraft | null>(() =>
    protocolId ? null : { name: '', description: '', steps: [newStep(0, 0, 'GNRH')] },
  );
  const [failed, setFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const nextKey = useRef(1000);

  // The sheet does not move for the Android keyboard. Giving up its height here shrinks the list, and Android then
  // scrolls the focused field into view.
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  const load = useCallback(async () => {
    if (!protocolId) return;
    setFailed(false);
    try {
      setDraft(draftFrom((await client.get<unknown>(`/reproduction/protocols/${protocolId}`)).data));
    } catch {
      setFailed(true);
    }
  }, [client, protocolId]);

  useEffect(() => {
    void load();
  }, [load]);

  const change = (next: Partial<ProtocolDraft>) => {
    setDirty(true);
    setDraft((d) => (d ? { ...d, ...next } : d));
  };
  const changeStep = (key: number, next: Partial<DraftStep>) => {
    setDirty(true);
    setDraft((d) => (d ? { ...d, steps: d.steps.map((s) => (s.key === key ? { ...s, ...next } : s)) } : d));
  };

  const save = async () => {
    if (!draft) return;
    const body = toProtocolBody(draft, protocolId !== null);
    const ok = await run(
      () => (protocolId ? client.patch(`/reproduction/protocols/${protocolId}`, body) : client.post('/reproduction/protocols', body)),
      protocolId ? 'repro.proto.form.updated' : 'repro.proto.form.created',
    );
    if (ok) {
      onSaved();
      onClose();
    }
  };

  return (
    <SheetModal
      visible
      onRequestClose={() => {
        if (!dirty) onClose();
      }}
      dismissable={!busy}
      scrollable={false}
      testID="proto-form-sheet"
    >
      <ScrollView
        style={{ flexShrink: 1 }}
        contentContainerStyle={{ gap: tokens.spacing.sm, padding: tokens.spacing.md }}
        keyboardShouldPersistTaps="handled"
      >
        <SheetTitle>{t(protocolId ? 'repro.proto.form.editTitle' : 'repro.proto.form.new')}</SheetTitle>

        {failed ? (
          <>
            <Text color="destructiveText">{t('repro.proto.failed')}</Text>
            <Button label={t('common.retry')} variant="secondary" onPress={() => void load()} />
          </>
        ) : draft === null ? (
          <Skeleton width="100%" height={160} />
        ) : (
          <>
            <TextField
              label={t('repro.proto.form.name')}
              value={draft.name}
              onChangeText={(name) => change({ name })}
              maxLength={120}
              testID="proto-form-name"
            />
            <TextField
              label={t('repro.proto.form.description')}
              value={draft.description}
              onChangeText={(description) => change({ description })}
              maxLength={500}
              optional
              multiline
            />

            {draft.steps.map((step, index) => {
              const n = format.numberSafe(index + 1);
              const named = (key: MessageKey) => `${t(key)}, ${t('repro.proto.form.stepN', { n })}`;
              return (
                <View
                  key={step.key}
                  style={{ gap: tokens.spacing.xs, borderTopWidth: 1, borderColor: colors.border, paddingTop: tokens.spacing.sm }}
                >
                  <Text role="body" color="popoverForeground" style={{ fontWeight: '700' }} accessibilityRole="header">
                    {t('repro.proto.form.stepN', { n })}
                  </Text>
                  <StepperField
                    label={t('repro.proto.form.day')}
                    value={step.day}
                    onChange={(day) => changeStep(step.key, { day })}
                    step={1}
                    decimals={0}
                    testID={`proto-form-day-${index}`}
                  />
                  <TextField
                    label={t('repro.proto.form.title')}
                    accessibilityName={named('repro.proto.form.title')}
                    value={step.title}
                    onChangeText={(title) => changeStep(step.key, { title })}
                    maxLength={120}
                    testID={`proto-form-title-${index}`}
                  />
                  <FilterChips
                    options={STEP_TYPES.map((type) => ({ key: type, label: t(TYPE_LABEL[type]), testID: `proto-form-type-${index}-${type}` }))}
                    selected={step.type}
                    onSelect={(type) => changeStep(step.key, { type })}
                    accessibilityLabel={named('repro.proto.form.type')}
                  />
                  <TextField
                    label={t('repro.proto.form.instruction')}
                    accessibilityName={named('repro.proto.form.instruction')}
                    value={step.instruction}
                    onChangeText={(instruction) => changeStep(step.key, { instruction })}
                    maxLength={500}
                    optional
                  />
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touchTarget.min }}>
                    <Text role="body" color="popoverForeground">
                      {t('repro.proto.form.required')}
                    </Text>
                    <Switch
                      accessibilityLabel={named('repro.proto.form.required')}
                      value={step.required}
                      onValueChange={(required) => changeStep(step.key, { required })}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.card}
                    />
                  </View>
                  {draft.steps.length > 1 ? (
                    <Button
                      label={t('repro.proto.form.removeStep')}
                      accessibilityLabel={named('repro.proto.form.removeStep')}
                      variant="secondary"
                      size="md"
                      onPress={() => change({ steps: draft.steps.filter((s) => s.key !== step.key) })}
                      testID={`proto-form-remove-${index}`}
                    />
                  ) : null}
                </View>
              );
            })}

            <Button
              label={t('repro.proto.form.addStep')}
              variant="secondary"
              onPress={() => {
                const last = draft.steps[draft.steps.length - 1];
                change({ steps: [...draft.steps, newStep(nextKey.current++, (last?.day ?? 0) + 1, 'OTHER')] });
              }}
              testID="proto-form-add"
            />
            {isDraftValid(draft) ? null : (
              <Text role="caption" color="mutedForeground">
                {t('repro.proto.form.invalid')}
              </Text>
            )}
            <Button
              label={t(protocolId ? 'repro.proto.form.save' : 'repro.proto.form.create')}
              loading={busy}
              disabled={!isDraftValid(draft)}
              onPress={() => void save()}
              testID="proto-form-save"
            />
          </>
        )}
        <Button label={t('common.cancel')} variant="secondary" onPress={onClose} disabled={busy} testID="proto-form-cancel" />
      </ScrollView>
      <View style={{ height: keyboard }} />
    </SheetModal>
  );
}
