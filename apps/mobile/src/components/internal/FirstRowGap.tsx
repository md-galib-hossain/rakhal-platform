import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../../providers/ThemeProvider.tsx';

/**
 * List row 0 is the sticky controls block, with a fog hanging under it. Row 1 starts this far below the block (the gap the
 * Animals page has), so the fog does not wash out the top of the first item.
 */
export function FirstRowGap({ index, children }: { index: number; children: ReactNode }) {
  const { tokens } = useTheme();
  return index === 1 ? <View style={{ paddingTop: tokens.spacing.sm }}>{children}</View> : children;
}
