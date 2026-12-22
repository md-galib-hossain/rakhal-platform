/**
 * Live fit of a plan's lines (T-20261222-galib-11). Online only. Asks `POST /feed/plans/preview-fit` (a read: nothing is
 * created) for the nutrient rows of the lines against one cow or an average animal, a beat after the last keystroke so
 * typing an amount does not fire a request per digit. A slow answer for older lines never overwrites a newer one.
 */
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { buildPreviewBody, parsePlanFit, type DraftPlanLine, type PlanFit, type PlanReference } from './plans-model.ts';

export type PreviewStatus = 'idle' | 'loading' | 'ready' | 'error';

export function usePlanPreview(
  lines: readonly DraftPlanLine[],
  reference: PlanReference,
  enabled = true,
): { status: PreviewStatus; fit: PlanFit | null; retry: () => void } {
  const { client } = useAuth();
  const [status, setStatus] = useState<PreviewStatus>('idle');
  const [fit, setFit] = useState<PlanFit | null>(null);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);

  const body = enabled ? buildPreviewBody(lines, reference) : null;
  // A stable key: the effect runs again when the question changes, not on every new object.
  const key = body === null ? '' : JSON.stringify(body);

  useEffect(() => {
    if (key === '') {
      seq.current += 1;
      setStatus('idle');
      setFit(null);
      return;
    }
    const run = (seq.current += 1);
    setStatus('loading');
    const timer = setTimeout(() => {
      client
        .post<unknown>('/feed/plans/preview-fit', JSON.parse(key) as Record<string, unknown>)
        .then((res) => {
          if (run !== seq.current) return;
          const parsed = parsePlanFit(res.data);
          setFit(parsed);
          setStatus(parsed ? 'ready' : 'error');
        })
        .catch(() => {
          if (run === seq.current) setStatus('error');
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [client, key, attempt]);

  return { status, fit, retry: () => setAttempt((n) => n + 1) };
}
