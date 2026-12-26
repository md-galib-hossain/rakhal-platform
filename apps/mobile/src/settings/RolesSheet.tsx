/**
 * Roles and permissions: list, view, edit, create and delete, as the web does. System roles are read-only (they are
 * shared by every farm). "Reset to default" fills a custom role with the Manager or Worker grants; nothing is written
 * until Save. One sheet with three views, so no sheet is ever stacked on another. Online only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { ApiError } from '@rakhal/api-client';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../components/actions/Button.tsx';
import { Card } from '../components/display/Card.tsx';
import { StatusBadge } from '../components/display/StatusBadge.tsx';
import { TextField } from '../components/forms/TextField.tsx';
import { Glyph } from '../components/internal/Glyph.tsx';
import { shouldStack } from '../components/internal/layout-rules.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { Heading, Text } from '../components/primitives/Text.tsx';
import { useFormat } from '../i18n/useFormat.ts';
import { can } from '../permissions/can.ts';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { ButtonPair, Feedback, SettingsSheetFrame, type LoadState } from './SettingsSheetFrame.tsx';
import {
  actionLabelKey,
  parseRoleList,
  resourceLabelKey,
  sameKeys,
  type ResourceActions,
  type Role,
  type RoleList,
  type TemplateBase,
} from './settings-model.ts';

/** `role` null = a new role. */
type Screen = { kind: 'list' } | { kind: 'edit'; role: Role | null } | { kind: 'delete'; role: Role };

const BASE_LABEL = { manager: 'roles.templateManager', worker: 'roles.templateWorker' } as const;

export function RolesSheet({ onClose }: { onClose: () => void }) {
  const { tokens } = useTheme();
  const { t } = useLocale();
  const format = useFormat();
  const { client, permissions } = useAuth();
  const canManage = can(permissions, 'settings.roles-manage');
  const [load, setLoad] = useState<LoadState>('loading');
  const [data, setData] = useState<RoleList>({ roles: [], catalogue: [], templates: [] });
  const [view, setView] = useState<Screen>({ kind: 'list' });
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [choosingReset, setChoosingReset] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const inFlight = useRef(false);

  const fetchRoles = useCallback(async () => {
    const res = await client.get<unknown>('/settings/roles');
    const parsed = parseRoleList(res.data);
    if (!parsed) throw new Error('unexpected roles payload');
    setData(parsed);
  }, [client]);

  const firstLoad = useCallback(async () => {
    setLoad('loading');
    try {
      await fetchRoles();
      setLoad('ready');
    } catch {
      setLoad('error');
    }
  }, [fetchRoles]);

  useEffect(() => {
    void firstLoad();
  }, [firstLoad]);

  const templateKeys = (base: TemplateBase) => data.templates.find((x) => x.base === base)?.keys ?? [];

  function go(next: Screen) {
    setFeedback(null);
    setChoosingReset(false);
    // Coming back from the delete confirmation keeps the unsaved ticks.
    if (next.kind === 'edit' && view.kind !== 'delete') {
      setKeys(new Set(next.role ? next.role.keys : templateKeys('worker')));
      setName('');
      setDescription('');
    }
    setView(next);
  }

  function changeKeys(next: Set<string>) {
    setFeedback(null);
    setKeys(next);
  }

  function reset(base: TemplateBase) {
    setKeys(new Set(templateKeys(base)));
    setChoosingReset(false);
    setFeedback({ ok: true, message: t(view.kind === 'edit' && view.role ? 'roles.resetStaged' : 'roles.templateApplied') });
  }

  /** One write at a time; reloads the list and returns to it. */
  async function write(action: () => Promise<unknown>, done: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      await action();
      await fetchRoles().catch(() => setLoad('error'));
      setView({ kind: 'list' });
      setFeedback({ ok: true, message: done });
    } catch (error) {
      // A refused request says why (name taken, members still assigned): show the server's reason.
      const reason = error instanceof ApiError && error.status < 500 ? error.message : t('settings.saveFailed');
      setFeedback({ ok: false, message: reason });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const role = view.kind === 'list' ? null : view.role;
  const readOnly = !canManage || (role !== null && !role.editable);
  const creating = view.kind === 'edit' && view.role === null;
  const dirty = creating ? name.trim().length >= 2 : role !== null && !sameKeys(keys, new Set(role.keys));

  function save() {
    if (creating) {
      const body = { name: name.trim(), description: description.trim() || undefined, permission_keys: [...keys] };
      void write(() => client.post('/settings/roles', body), t('roles.created', { name: body.name }));
    } else if (role) {
      void write(
        () => client.patch(`/settings/roles/${role.id}/permissions`, { permission_keys: [...keys] }),
        t('roles.saved', { name: role.name }),
      );
    }
  }

  const title =
    view.kind === 'list'
      ? t('roles.title')
      : view.kind === 'delete'
        ? t('roles.deleteTitle', { name: view.role.name })
        : (view.role?.name ?? t('roles.createTitle'));

  const footer = (
    <View style={{ gap: tokens.spacing.sm }}>
      {feedback ? <Feedback ok={feedback.ok} message={feedback.message} /> : null}
      {view.kind === 'list' ? (
        <>
          {canManage && load === 'ready' ? (
            <Button label={t('roles.create')} onPress={() => go({ kind: 'edit', role: null })} testID="roles-create" />
          ) : null}
          <Button label={t('common.close')} variant="ghost" onPress={onClose} testID="roles-close" />
        </>
      ) : null}

      {view.kind === 'edit' && choosingReset ? (
        <>
          <Text role="label">{t('roles.resetTo')}</Text>
          <View style={{ flexDirection: 'row', gap: tokens.spacing.sm }}>
            {data.templates.map((template) => (
              <View key={template.base} style={{ flex: 1, flexDirection: 'row' }}>
                <Button
                  label={t(BASE_LABEL[template.base])}
                  variant="secondary"
                  grow
                  onPress={() => reset(template.base)}
                  testID={`roles-reset-${template.base}`}
                />
              </View>
            ))}
          </View>
          <Button label={t('common.cancel')} variant="ghost" onPress={() => setChoosingReset(false)} />
        </>
      ) : null}

      {view.kind === 'edit' && !choosingReset ? (
        <>
          {!readOnly ? (
            <ButtonPair>
              <Button
                label={creating ? t('roles.startFrom') : t('settings.resetDefault')}
                variant="secondary"
                size="lg"
                grow
                onPress={() => setChoosingReset(true)}
                disabled={saving || data.templates.length === 0}
                testID="roles-reset"
              />
              <Button
                label={creating ? t('roles.create') : t('common.save')}
                grow
                onPress={save}
                loading={saving}
                disabled={!dirty}
                testID="roles-save"
              />
            </ButtonPair>
          ) : null}
          <Button
            label={t('common.back')}
            variant="ghost"
            onPress={() => go({ kind: 'list' })}
            disabled={saving}
            testID="roles-back"
          />
        </>
      ) : null}

      {view.kind === 'delete' ? (
        <>
          <Button
            label={t('roles.delete')}
            variant="destructive"
            size="lg"
            loading={saving}
            onPress={() =>
              void write(() => client.delete(`/settings/roles/${view.role.id}`), t('roles.deleted', { name: view.role.name }))
            }
            testID="roles-delete-confirm"
          />
          <Button
            label={t('common.cancel')}
            variant="secondary"
            size="lg"
            disabled={saving}
            onPress={() => go({ kind: 'edit', role: view.role })}
          />
        </>
      ) : null}
    </View>
  );

  return (
    <SettingsSheetFrame
      testID="roles-sheet"
      title={title}
      onClose={view.kind === 'list' ? onClose : () => go({ kind: 'list' })}
      busy={saving}
      load={load}
      onRetry={() => void firstLoad()}
      footer={footer}
    >
      {view.kind === 'list' ? (
        <>
          <Text role="caption" color="mutedForeground">
            {t('roles.description')}
          </Text>
          {data.roles.map((item) => (
            <Card key={item.id} padding="none">
              <PressableSurface
                accessibilityRole="button"
                accessibilityLabel={t('roles.open', { name: item.name })}
                pressedStyle="overlay"
                onPress={() => go({ kind: 'edit', role: item })}
                testID={`role-${item.id}`}
                style={{ padding: tokens.spacing.md, gap: tokens.spacing.xs, borderRadius: tokens.radius.lg }}
              >
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: tokens.spacing.sm }}>
                  <Text role="label">{item.name}</Text>
                  <StatusBadge label={t(item.isSystem ? 'roles.system' : 'roles.custom')} tone="neutral" />
                </View>
                <Text role="caption" color="mutedForeground">
                  {t('roles.summary', {
                    members: format.numberSafe(item.memberCount),
                    grants: format.numberSafe(item.keys.length),
                  })}
                </Text>
                {item.description ? (
                  <Text role="caption" color="mutedForeground">
                    {item.description}
                  </Text>
                ) : null}
              </PressableSurface>
            </Card>
          ))}
        </>
      ) : null}

      {view.kind === 'delete' ? <Text color="mutedForeground">{t('roles.deleteMessage')}</Text> : null}

      {view.kind === 'edit' ? (
        <>
          {creating ? (
            <>
              <TextField label={t('roles.name')} value={name} onChangeText={setName} maxLength={50} testID="roles-name" />
              <TextField
                label={t('roles.descriptionLabel')}
                value={description}
                onChangeText={setDescription}
                maxLength={255}
                optional
              />
            </>
          ) : null}
          {role && !role.editable ? <Text color="mutedForeground">{t('roles.systemReadOnly')}</Text> : null}
          <PermissionGrid catalogue={data.catalogue} keys={keys} onChange={changeKeys} disabled={readOnly || saving} />
          {role && role.editable && canManage ? (
            <Button
              label={t('roles.delete')}
              variant="ghost"
              onPress={() => go({ kind: 'delete', role })}
              disabled={saving}
              testID="roles-delete"
            />
          ) : null}
        </>
      ) : null}
    </SettingsSheetFrame>
  );
}

function PermissionGrid({
  catalogue,
  keys,
  onChange,
  disabled,
}: {
  catalogue: ResourceActions[];
  keys: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  disabled: boolean;
}) {
  const { tokens } = useTheme();
  const { t } = useLocale();

  function set(list: string[], granted: boolean) {
    const next = new Set(keys);
    for (const key of list) {
      if (granted) next.add(key);
      else next.delete(key);
    }
    onChange(next);
  }

  return (
    <>
      {catalogue.map(({ resource, actions }) => {
        const resourceKey = resourceLabelKey(resource);
        const resourceName = resourceKey ? t(resourceKey) : resource;
        const all = actions.map((a) => `${resource}.${a}`);
        const allOn = all.every((k) => keys.has(k));
        return (
          <Card key={resource} padding="md" style={{ gap: tokens.spacing.sm }}>
            <Heading role="h2">{resourceName}</Heading>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.sm }}>
              {actions.length > 1 ? (
                <Check
                  label={t('roles.all')}
                  accessibilityLabel={t('roles.allOf', { resource: resourceName })}
                  checked={allOn}
                  disabled={disabled}
                  onPress={() => set(all, !allOn)}
                  testID={`perm-${resource}-all`}
                />
              ) : null}
              {actions.map((action) => {
                const key = `${resource}.${action}`;
                const actionKey = actionLabelKey(action);
                const label = actionKey ? t(actionKey) : action;
                return (
                  <Check
                    key={action}
                    label={label}
                    accessibilityLabel={t('roles.permissionLabel', { resource: resourceName, action: label })}
                    checked={keys.has(key)}
                    disabled={disabled}
                    onPress={() => set([key], !keys.has(key))}
                    testID={`perm-${key}`}
                  />
                );
              })}
            </View>
          </Card>
        );
      })}
    </>
  );
}

/** A 48dp checkbox chip: box with a tick plus the word, so state never rests on colour. */
function Check({
  label,
  accessibilityLabel,
  checked,
  disabled,
  onPress,
  testID,
}: {
  label: string;
  accessibilityLabel: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const { colors, tokens } = useTheme();
  const stacked = shouldStack(useWindowDimensions().fontScale);
  return (
    <PressableSurface
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked, disabled }}
      pressedStyle="overlay"
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: tokens.spacing.sm,
        // Two per row, one at large text. A content-sized chip drops the last Bangla word (LESSONS 2026-12-22).
        flexBasis: stacked ? '100%' : '47%',
        flexGrow: 1,
        minHeight: tokens.touchTarget.min,
        paddingHorizontal: tokens.spacing.md,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: checked ? colors.primaryEdge : colors.border,
        backgroundColor: checked ? colors.successTint : colors.card,
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: tokens.radius.sm,
          borderWidth: checked ? 0 : 1.5,
          borderColor: colors.inputBorder,
          backgroundColor: checked ? colors.primary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked ? <Glyph name="check" size={16} color="primaryForeground" /> : null}
      </View>
      <Text role="label" color={disabled ? 'mutedForeground' : 'foreground'} style={{ flex: 1 }}>
        {label}
      </Text>
    </PressableSurface>
  );
}
