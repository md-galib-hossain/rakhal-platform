/**
 * What an animal needs per day, and the farm's tolerance bands (T-20261221-galib-01). Online only.
 * The requirement comes from `POST /feed/plans/preview-fit` with an empty ration (the server's own model, the one the web
 * Requirements tab shows), for a cow (`cattleId`) or an average animal (`manual`). It is a read: no data is written.
 * The bands come once per mount from `GET /feed/requirement-settings` and fall back to the server defaults.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { DEFAULT_BANDS, type FitBands } from './fit.ts';
import {
  buildRequirementBody,
  parseBands,
  parseGroupRequirement,
  parseRequirement,
  type AnimalInput,
  type GroupRequirement,
  type Requirement,
} from './formulator-model.ts';

export type RequirementTarget = { cattleId: string } | { groupId: string } | { animal: AnimalInput } | null;
export type RequirementStatus = 'idle' | 'loading' | 'ready' | 'error';

export function useRequirement(target: RequirementTarget, enabled = true): {
  status: RequirementStatus;
  requirement: Requirement | null;
  /** W1: who is in the group and the mixed-group warning; null for a cow or an average animal. */
  group: GroupRequirement | null;
  retry: () => void;
} {
  const { client } = useAuth();
  const [status, setStatus] = useState<RequirementStatus>('idle');
  const [requirement, setRequirement] = useState<Requirement | null>(null);
  const [group, setGroup] = useState<GroupRequirement | null>(null);
  const [attempt, setAttempt] = useState(0);
  const seq = useRef(0);

  // A stable key: the effect re-runs when the target means something else, not on every new object.
  const key = target === null ? '' : 'cattleId' in target ? `c:${target.cattleId}` : 'groupId' in target ? `g:${target.groupId}` : `a:${target.animal.weightKg}:${target.animal.milkLitres}`;

  useEffect(() => {
    if (!enabled || target === null) {
      setStatus('idle');
      setRequirement(null);
      setGroup(null);
      return;
    }
    const run = (seq.current += 1);
    setStatus('loading');
    // Wait a beat so typing a weight does not fire a request per keystroke.
    const timer = setTimeout(() => {
      if ('groupId' in target) {
        client
          .get<unknown>('/feed/requirements', { query: { animalGroupId: target.groupId } })
          .then((res) => {
            if (run !== seq.current) return;
            const parsed = parseGroupRequirement(res.data);
            setGroup(parsed);
            setRequirement(parsed?.requirement ?? null);
            setStatus(parsed ? 'ready' : 'error');
          })
          .catch(() => {
            if (run !== seq.current) return;
            setStatus('error');
          });
        return;
      }
      setGroup(null);
      client
        .post<unknown>('/feed/plans/preview-fit', buildRequirementBody(target))
        .then((res) => {
          if (run !== seq.current) return;
          const parsed = parseRequirement(res.data);
          setRequirement(parsed);
          setStatus(parsed ? 'ready' : 'error');
        })
        .catch(() => {
          if (run !== seq.current) return;
          setStatus('error');
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [client, key, enabled, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { status, requirement, group, retry };
}

/** The farm's fit bands; the server defaults until (or unless) they load. */
export function useFitBands(enabled = true): FitBands {
  const { client } = useAuth();
  const [bands, setBands] = useState<FitBands>(DEFAULT_BANDS);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    client
      .get<unknown>('/feed/requirement-settings')
      .then((res) => {
        if (alive) setBands(parseBands(res.data));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client, enabled]);
  return bands;
}
