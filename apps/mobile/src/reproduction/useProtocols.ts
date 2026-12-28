/**
 * Data for the Protocols view (online only): templates, instances of one status tab, and each instance's animal label
 * (the instance payload carries only `cattle_id`). A sequence guard drops a slow answer for an old tab.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider.tsx';
import { isActive, parseInstances, parseProtocols, type Instance, type InstanceTab, type Protocol } from './protocol-model.ts';

export type LoadStatus = 'loading' | 'ready' | 'error';

const PAGE_SIZE = 50;

export function useProtocols(enabled: boolean, tab: InstanceTab) {
  const { client } = useAuth();
  const [protocols, setProtocols] = useState<Protocol[]>([]);
  const [instances, setInstances] = useState<Instance[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<LoadStatus>('loading');
  const seq = useRef(0);
  const asked = useRef(new Set<string>());

  const load = useCallback(async () => {
    const run = (seq.current += 1);
    try {
      // "Active" is two statuses on the server: a protocol with a future start is SCHEDULED, not IN_PROGRESS.
      const statuses = tab === 'active' ? ['IN_PROGRESS', 'SCHEDULED'] : [tab];
      const [templates, ...pages] = await Promise.all([
        client.get<unknown>('/reproduction/protocols', { query: { limit: PAGE_SIZE } }),
        ...statuses.map((s) => client.get<unknown>('/reproduction/protocols/instances', { query: { status: s, limit: PAGE_SIZE } })),
      ]);
      if (run !== seq.current) return;
      const found = pages.flatMap((p) => parseInstances(p.data));
      setProtocols(parseProtocols(templates.data));
      setInstances(tab === 'active' ? found.filter((i) => isActive(i.status)) : found);
      setStatus('ready');

      const missing = [...new Set(found.map((i) => i.cattleId))].filter((id) => !asked.current.has(id));
      for (const id of missing) {
        asked.current.add(id);
        client
          .get<{ name?: string | null; tagNumber?: string }>(`/cattle/${id}`)
          .then((res) => {
            const label = [res.data?.name, res.data?.tagNumber].filter(Boolean).join(' · ');
            if (label) setNames((prev) => ({ ...prev, [id]: label }));
          })
          .catch(() => asked.current.delete(id));
      }
    } catch {
      if (run !== seq.current) return;
      setStatus((s) => (s === 'ready' ? 'ready' : 'error'));
    }
  }, [client, tab]);

  useEffect(() => {
    if (!enabled) return;
    setStatus('loading');
    void load();
  }, [enabled, load]);

  const retry = useCallback(() => {
    setStatus('loading');
    void load();
  }, [load]);

  return { protocols, instances, names, status, reload: load, retry };
}
