/**
 * Report data (T-20261229-galib-06). Online only: nothing is cached on the phone and no write is queued (ADR-006).
 * Light on the network: a finished report is read once and kept while the screen lives, so stepping between months is
 * instant; only a report that is still being prepared is polled, only while the screen is focused, for 10 minutes.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isPending, parseDetail, POLL_MAX_MS, POLL_MS, type ReportDetail } from './reports-model.ts';

/** `useFocusEffect` (not the safe variant, which loops under Jest: LESSONS 2026-12-24). */
export function useScreenFocused(): boolean {
  const [focused, setFocused] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused;
}

export interface ReportRead {
  detail: ReportDetail | null;
  error: unknown;
  /** Polling gave up: offer "Check again". */
  timedOut: boolean;
  reload: () => void;
}

export function useReport(id: string | null, focused: boolean): ReportRead {
  const { client, farmId } = useAuth();
  const key = id === null ? null : `${farmId}|${id}`;
  const cache = useRef(new Map<string, ReportDetail>());
  const started = useRef(new Map<string, number>());
  const [, setVersion] = useState(0);
  const [failure, setFailure] = useState<{ key: string; error: unknown } | null>(null);
  const [expired, setExpired] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (key === null || id === null || !focused) return;
    const known = cache.current.get(key);
    if (known && !isPending(known.status)) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const res = await client.get<unknown>(`/reports/${encodeURIComponent(id)}`);
        const detail = parseDetail(res.data);
        if (!detail) throw new Error('bad payload');
        if (!alive) return;
        cache.current.set(key, detail);
        setFailure(null);
        setVersion((v) => v + 1);
        if (!isPending(detail.status)) return;
        if (!started.current.has(key)) started.current.set(key, Date.now());
        if (Date.now() - started.current.get(key)! >= POLL_MAX_MS) setExpired(key);
        else timer = setTimeout(() => void read(), POLL_MS);
      } catch (error) {
        if (alive) setFailure({ key, error });
      }
    };
    void read();
    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [client, id, key, focused, attempt]);

  const reload = useCallback(() => {
    if (key !== null) {
      started.current.delete(key);
      if (isPending(cache.current.get(key)?.status)) cache.current.delete(key);
    }
    setFailure(null);
    setExpired(null);
    setAttempt((n) => n + 1);
  }, [key]);

  return {
    detail: key === null ? null : (cache.current.get(key) ?? null),
    error: failure && failure.key === key ? failure.error : null,
    timedOut: key !== null && expired === key,
    reload,
  };
}
