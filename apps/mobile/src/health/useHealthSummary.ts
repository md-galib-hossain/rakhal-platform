/** `GET /health/summary`. A failed refresh keeps the last figures; `failed` is only true when there are none. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useSync } from '../offline/SyncProvider.tsx';
import { parseSummary, type HealthSummary } from './health-model.ts';

export function useHealthSummary() {
  const { client } = useAuth();
  const { snapshot } = useSync();
  const [data, setData] = useState<HealthSummary | null>(null);
  const [error, setError] = useState(false);
  const seq = useRef(0);

  const reload = useCallback(() => {
    const run = (seq.current += 1);
    void client
      .get<unknown>('/health/summary')
      .then((res) => {
        if (run !== seq.current) return;
        setData(parseSummary(res.data));
        setError(false);
      })
      .catch(() => {
        if (run === seq.current) setError(true);
      });
  }, [client]);

  useEffect(reload, [reload]);

  // Fewer writes waiting = something reached the server.
  const waiting = useRef(snapshot.waiting);
  useEffect(() => {
    if (snapshot.waiting < waiting.current) reload();
    waiting.current = snapshot.waiting;
  }, [snapshot.waiting, reload]);

  return { data, failed: error && data === null, reload };
}
