/** Farm score, season and badges of the Scoreboard header. Badges are extra: if they fail the header still shows. */
import { NetworkError } from '@rakhal/api-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { parseBadges, parseSummary, type Badge, type Summary } from './scoreboard-model.ts';

export interface SummaryState {
  summary: Summary | null;
  /** Null while loading or when they could not be read. */
  badges: Badge[] | null;
  error: 'network' | 'generic' | null;
  reload: () => void;
}

export function useSummary(): SummaryState {
  const { client } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [badges, setBadges] = useState<Badge[] | null>(null);
  const [error, setError] = useState<'network' | 'generic' | null>(null);
  const seq = useRef(0);

  const reload = useCallback(() => {
    const run = (seq.current += 1);
    client
      .get<unknown>('/scoreboard/summary')
      .then((res) => {
        if (run !== seq.current) return;
        setSummary(parseSummary(res.data));
        setError(null);
      })
      .catch((cause: unknown) => {
        if (run === seq.current) setError(cause instanceof NetworkError ? 'network' : 'generic');
      });
    client
      .get<unknown>('/scoreboard/badges')
      .then((res) => {
        if (run === seq.current) setBadges(parseBadges(res.data));
      })
      .catch(() => undefined);
  }, [client]);

  useEffect(() => {
    reload();
    return () => {
      seq.current += 1;
    };
  }, [reload]);

  return { summary, badges, error, reload };
}
