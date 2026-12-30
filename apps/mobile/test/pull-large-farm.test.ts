import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrate } from '../src/offline/migrations.ts';
import { buildPullSpecs, pullEntity, readCache } from '../src/offline/pull.ts';
import { createNodeSqliteDb } from './helpers/node-sqlite-db.ts';
import { apiError, createFakeApi, page } from './helpers/fake-api.ts';

const NOW = Date.UTC(2026, 10, 15, 12, 0, 0);
const cattle = buildPullSpecs(NOW).find((s) => s.entity === 'cattle')!;
const cow = (n: number) => ({ id: `c${n}`, tagNumber: `T${n}`, deletedAt: null });

async function freshDb() {
  const db = createNodeSqliteDb();
  await migrate(db);
  return db;
}

/** One cow per page; the request numbered `limitedCall` is refused once with a 429. */
function pagedApi(pages: number, limitedCall: number) {
  let calls = 0;
  return createFakeApi((call) => {
    calls += 1;
    if (calls === limitedCall) throw apiError(429, 'RATE_LIMITED');
    const n = Number(call.query?.cursor ?? 0);
    return page([cow(n)], n + 1 < pages ? String(n + 1) : undefined);
  });
}

test('a farm with more than 100 pages is pulled in full, waiting out the rate limit', async () => {
  const db = await freshDb();
  const { api } = pagedApi(101, 101);
  const waits: number[] = [];

  const count = await pullEntity(api, db, 'farm', cattle, NOW, { pause: async (ms) => void waits.push(ms) });

  assert.equal(count, 101);
  assert.deepEqual(waits, [61_000]);
});

test('a pull cancelled while waiting writes nothing', async () => {
  const db = await freshDb();
  let cancelled = false;

  await assert.rejects(
    pullEntity(pagedApi(3, 2).api, db, 'farm', cattle, NOW, {
      pause: async () => {
        cancelled = true;
      },
      cancelled: () => cancelled,
    }),
    /cancelled/,
  );

  assert.equal((await readCache(db, 'farm', 'cattle')).length, 0);
});

test('a first download saves rows while later pages are still coming', async () => {
  const db = await freshDb();
  const seen: number[] = [];

  await pullEntity(pagedApi(25, 0).api, db, 'farm', cattle, NOW, {
    onPartial: async () => void seen.push((await readCache(db, 'farm', 'cattle')).length),
  });

  // After the first page, then every tenth: reading the whole list back after each page is too much work.
  assert.deepEqual(seen, [1, 11, 21]);
  assert.equal((await readCache(db, 'farm', 'cattle')).length, 25);
});

test('a refresh of an already downloaded herd never writes part of it', async () => {
  const db = await freshDb();
  await pullEntity(pagedApi(2, 0).api, db, 'farm', cattle, NOW);
  let partials = 0;

  await assert.rejects(
    pullEntity(pagedApi(5, 3).api, db, 'farm', cattle, NOW, { onPartial: async () => void (partials += 1) }),
  );

  assert.equal(partials, 0);
  assert.equal((await readCache(db, 'farm', 'cattle')).length, 2);
});
