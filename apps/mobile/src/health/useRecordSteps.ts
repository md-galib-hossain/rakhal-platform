/** Records steps one by one (each its own write), stopping at the first failure so the count stays true. */
import { useCallback } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { OPEN_STATUSES, parseTask, recordRequest, type StepTask } from './rounds-model.ts';

const MAX_PAGES = 10;

export interface RecordResult {
  done: number;
  total: number;
  error?: unknown;
}

export function useRecordSteps() {
  const { client } = useAuth();
  return useCallback(
    async (planId: string | null, taskIds: readonly string[]): Promise<RecordResult> => {
      const wanted = new Set(taskIds);
      const found: StepTask[] = [];
      let done = 0;
      try {
        let cursor: string | undefined;
        for (let page = 0; page < MAX_PAGES && found.length < wanted.size; page += 1) {
          const res = await client.get<unknown>('/health/tasks', {
            query: { ...(planId === null ? { noPlan: 'true' } : { healthPlanId: planId }), statuses: OPEN_STATUSES, sortBy: 'due', sortOrder: 'asc', limit: 100, ...(cursor ? { cursor } : {}) },
          });
          found.push(...(Array.isArray(res.data) ? res.data.map(parseTask) : []).filter((task) => wanted.has(task.id)));
          const meta = (res.meta ?? {}) as { hasNextPage?: boolean; endCursor?: string | null };
          if (!meta.hasNextPage || !meta.endCursor) break;
          cursor = meta.endCursor;
        }
        for (const task of found) {
          const { path, body } = recordRequest(task, Date.now());
          await client.post(path, body);
          done += 1;
        }
      } catch (error) {
        return { done, total: wanted.size, error };
      }
      // A step not in the open list was finished by someone else in the meantime: nothing to send for it.
      return { done, total: wanted.size };
    },
    [client],
  );
}
