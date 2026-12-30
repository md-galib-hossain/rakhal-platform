/** What a Healthcare tab hands the screen: its icon toolbar, the list under the tabs, and its sheets. */
import type { ReactNode } from 'react';
import type { ListToolbarProps } from '../components/actions/ListToolbar.tsx';

export type HealthTab = 'sick' | 'work' | 'plans';

export interface TabView {
  toolbar: ListToolbarProps;
  body: ReactNode;
  /** Kept mounted while another tab shows, so a closing sheet finishes its animation. */
  sheets: ReactNode;
}
