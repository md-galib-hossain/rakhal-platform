import { useLocalSearchParams } from 'expo-router';
import { SupportScreen } from '../../src/support/SupportScreen.tsx';

/** Hidden tab reached from More > Help & feedback; `?ticket=<id>` opens that ticket (notifications). */
export default function SupportRoute() {
  const { ticket } = useLocalSearchParams<{ ticket?: string }>();
  return <SupportScreen ticketId={typeof ticket === 'string' ? ticket : undefined} />;
}
