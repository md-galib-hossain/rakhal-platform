/**
 * More menu: the bottom-bar "More" button opens this animated bottom sheet (SheetModal: scrim fade + slide up from the
 * bottom, reduce-motion aware) with every navigation item that is not in the bar. It is a menu, not a page.
 * Tiles are permission-filtered by `visibleMoreItems`. Choosing one closes the sheet, then navigates.
 * ADR-007: 1px borders and token fills only, no shadows.
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import { FeedIcon, InventoryIcon, MoreIcon, TasksIcon } from '../assets/icons/index.ts';
import { PressableSurface } from '../components/internal/PressableSurface.tsx';
import { SheetModal, SheetTitle } from '../components/internal/SheetModal.tsx';
import { Text } from '../components/primitives/Text.tsx';
import { useLocale } from '../providers/LocaleProvider.tsx';
import { useTheme } from '../providers/ThemeProvider.tsx';
import { visibleMoreItems, type MoreItem, type MoreItemKey } from './nav-config.ts';

export interface MoreMenuSheetProps {
  visible: boolean;
  /** Current path, to mark the open destination. */
  pathname: string;
  onClose: () => void;
}

function itemIcon(key: MoreItemKey, color: string): ReactNode {
  const size = 26;
  switch (key) {
    case 'inventory':
      return <InventoryIcon size={size} color={color} />;
    case 'tasks':
      return <TasksIcon size={size} color={color} />;
    case 'feed':
      return <FeedIcon size={size} color={color} />;
    default:
      return <MoreIcon size={size} color={color} />;
  }
}

export function MoreMenuSheet({ visible, pathname, onClose }: MoreMenuSheetProps) {
  const { permissions } = useAuth();
  const { colors, tokens } = useTheme();
  const { t } = useLocale();
  const items = visibleMoreItems(permissions);

  const open = (item: MoreItem) => {
    onClose();
    router.push(item.href);
  };

  return (
    <SheetModal visible={visible} onRequestClose={onClose} testID="more-menu-sheet">
      <SheetTitle>{t('nav.more')}</SheetTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing.md }}>
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <PressableSurface
              key={item.key}
              accessibilityRole="button"
              accessibilityLabel={t(item.labelKey)}
              accessibilityState={{ selected: active }}
              pressedStyle="overlay"
              onPress={() => open(item)}
              testID={`more-menu-${item.key}`}
              style={{
                flexBasis: '47%',
                flexGrow: 1,
                minHeight: 88,
                alignItems: 'center',
                justifyContent: 'center',
                gap: tokens.spacing.xs,
                padding: tokens.spacing.md,
                borderRadius: tokens.radius.lg,
                borderWidth: 1,
                borderColor: active ? colors.primaryEdge : colors.border,
                backgroundColor: active ? colors.successTint : colors.card,
              }}
            >
              {itemIcon(item.key, active ? colors.primaryText : colors.foreground)}
              <Text role="label" weight="semibold" color={active ? 'primaryText' : 'foreground'} style={{ textAlign: 'center' }}>
                {t(item.labelKey)}
              </Text>
            </PressableSurface>
          );
        })}
      </View>
    </SheetModal>
  );
}
