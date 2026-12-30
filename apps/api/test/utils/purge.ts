import type { PrismaService } from '../../src/core/database/prisma/prisma.service';

/** Seeded by `prisma/seed.ts`; never deleted. */
const SEEDED_USERS = [
  'owner@demo.rakhal.test',
  'manager@demo.rakhal.test',
  'worker@demo.rakhal.test',
  'worker2@demo.rakhal.test',
];

interface ForeignKey {
  child: string;
  parent: string;
  childCols: string[];
  parentCols: string[];
  onDelete: string;
}

type Tx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];

export interface TestAccounts {
  userIds?: (string | undefined)[];
  /** Farms whose owner is not in `userIds`, e.g. one made under the seeded demo owner. */
  farmIds?: (string | undefined)[];
}

/**
 * Deletes the given test users and farms (plus every farm those users own) and
 * every row that hangs off them, following the database's own foreign keys, so a
 * new table needs no change here. Throws instead of leaving anything behind.
 *
 * Guards, because the dev database also holds real farms: only accounts with a
 * `.test` email are touched, never the seeded demo users or "Demo Farm".
 */
export async function purgeTestAccounts(
  prisma: PrismaService,
  accounts: TestAccounts,
): Promise<void> {
  const userIds = accounts.userIds?.filter((id): id is string => !!id) ?? [];
  const farmIds = accounts.farmIds?.filter((id): id is string => !!id) ?? [];

  const users = await prisma.user.findMany({
    where: { id: { in: userIds }, email: { notIn: SEEDED_USERS } },
    select: { id: true, email: true },
  });
  const farms = await prisma.farm.findMany({
    where: {
      OR: [
        { id: { in: farmIds } },
        { ownerId: { in: users.map((u) => u.id) } },
      ],
    },
    select: { id: true, name: true, owner: { select: { email: true } } },
  });

  const emails = [
    ...users.map((u) => u.email),
    ...farms.map((f) => f.owner?.email),
  ];
  if (
    emails.some((email) => !email?.endsWith('.test')) ||
    farms.some((f) => f.name === 'Demo Farm')
  ) {
    throw new Error(
      `purgeTestAccounts refused, not test data: ${farms.map((f) => f.name).join(', ')}`,
    );
  }

  await prisma.$transaction(
    async (tx) => {
      // Turns off FK and append-only triggers for this transaction only, so
      // rows can go in any order. That is why every child is collected first.
      await tx.$executeRawUnsafe(
        `SET LOCAL session_replication_role = replica`,
      );
      await deleteTree(tx, {
        farms: farms.map((f) => f.id),
        users: users.map((u) => u.id),
      });
    },
    { timeout: 30_000 },
  );
}

async function deleteTree(
  tx: Tx,
  roots: { farms: string[]; users: string[] },
): Promise<void> {
  // Table names come back as `regclass` prints them, quoted where needed.
  const keys = await tx.$queryRawUnsafe<ForeignKey[]>(`
    SELECT c.conrelid::regclass::text AS "child",
           c.confrelid::regclass::text AS "parent",
           (SELECT array_agg(a.attname::text ORDER BY k.n)
              FROM unnest(c.conkey) WITH ORDINALITY k(num, n)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS "childCols",
           (SELECT array_agg(a.attname::text ORDER BY k.n)
              FROM unnest(c.confkey) WITH ORDINALITY k(num, n)
              JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num) AS "parentCols",
           c.confdeltype::text AS "onDelete"
      FROM pg_constraint c
     WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace`);

  const doomed = new Map<string, Set<string>>();
  const collect = async (table: string, where: string, ids: string[]) => {
    const rows = await tx.$queryRawUnsafe<{ ctid: string }[]>(
      `SELECT ctid::text AS ctid FROM ${table} WHERE ${where}`,
      ids,
    );
    const set = doomed.get(table) ?? new Set<string>();
    const before = set.size;
    rows.forEach((r) => set.add(r.ctid));
    doomed.set(table, set);
    return set.size > before;
  };

  await collect('"Farm"', `id = ANY($1::text[])`, roots.farms);
  await collect('"User"', `id = ANY($1::text[])`, roots.users);

  // Columns that carry a farm id without a foreign key.
  const loose = await tx.$queryRawUnsafe<{ table: string }[]>(`
    SELECT format('%I', table_name) AS "table" FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = 'farmId'`);
  for (const { table } of loose) {
    await collect(table, `"farmId"::text = ANY($1::text[])`, roots.farms);
  }

  for (let grew = true; grew; ) {
    grew = false;
    for (const key of keys) {
      const parents = doomed.get(key.parent);
      // SET NULL children are kept: they are cleared below.
      if (!parents?.size || key.onDelete === 'n') continue;
      const added = await collect(key.child, matches(key), [...parents]);
      grew = grew || added;
    }
  }

  // Delete first: clearing a column moves a row, which would stale its ctid.
  const clears = [];
  for (const key of keys.filter((k) => k.onDelete === 'n')) {
    const parents = doomed.get(key.parent);
    if (!parents?.size) continue;
    const ids = await tx.$queryRawUnsafe<Record<string, string>[]>(
      `SELECT ${quoted(key.parentCols)} FROM ${key.parent} WHERE ctid = ANY($1::text[]::tid[])`,
      [...parents],
    );
    clears.push({ key, ids: ids.map((row) => row[key.parentCols[0]]) });
  }
  for (const [table, set] of doomed) {
    if (!set.size) continue;
    await tx.$executeRawUnsafe(
      `DELETE FROM ${table} WHERE ctid = ANY($1::text[]::tid[])`,
      [...set],
    );
  }
  for (const { key, ids } of clears) {
    const [col] = key.childCols;
    await tx.$executeRawUnsafe(
      `UPDATE ${key.child} SET "${col}" = NULL WHERE "${col}" = ANY($1::text[])`,
      ids,
    );
  }
}

function quoted(cols: string[]): string {
  return cols.map((c) => `"${c}"`).join(', ');
}

/** Rows of `key.child` pointing at the parent rows whose ctids are `$1`. */
function matches({ parent, childCols, parentCols }: ForeignKey): string {
  return `(${quoted(childCols)}) IN (SELECT ${quoted(parentCols)} FROM ${parent} WHERE ctid = ANY($1::text[]::tid[]))`;
}
