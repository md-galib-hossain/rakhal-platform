import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { ANIMAL_BADGE_CODES } from './badge.service';

export interface ShownBadges {
  badge_codes: string[];
  /** How often each shown badge was earned; only those earned more than once. */
  badge_times: Record<string, number>;
}

export const NO_BADGES: ShownBadges = { badge_codes: [], badge_times: {} };

/** The earned badges each animal shows, in a fixed order. One read for any number of animals. */
export async function shownBadges(
  prisma: PrismaService,
  farmId: string,
  cattleIds: readonly string[],
): Promise<Map<string, ShownBadges>> {
  if (cattleIds.length === 0) return new Map();
  const rows = await prisma.cattle.findMany({
    where: { farmId, id: { in: [...new Set(cattleIds)] } },
    select: {
      id: true,
      hiddenBadgeCodes: true,
      ratingBadges: { where: { farmId }, select: { code: true } },
    },
  });
  return new Map(
    rows.map((row) => {
      const times: Record<string, number> = {};
      for (const { code } of row.ratingBadges ?? [])
        times[code] = (times[code] ?? 0) + 1;
      const hidden = new Set(row.hiddenBadgeCodes ?? []);
      const codes = ANIMAL_BADGE_CODES.filter(
        (c) => times[c] && !hidden.has(c),
      );
      return [
        row.id,
        {
          badge_codes: codes,
          badge_times: Object.fromEntries(
            codes.filter((c) => times[c] > 1).map((c) => [c, times[c]]),
          ),
        },
      ];
    }),
  );
}

/** Adds `badge_codes` and `badge_times` to every animal node of a family tree (any depth; nodes may be shared between branches). */
export async function withTreeBadges<T>(
  prisma: PrismaService,
  farmId: string,
  tree: T,
): Promise<T> {
  const nodes: (Record<string, unknown> & { id: string })[] = [];
  const seen = new Set<object>();
  const walk = (value: unknown) => {
    if (!value || typeof value !== 'object' || value instanceof Date) return;
    if (seen.has(value)) return;
    seen.add(value);
    const node = value as Record<string, unknown>;
    if (typeof node.id === 'string')
      nodes.push(node as Record<string, unknown> & { id: string });
    Object.values(node).forEach(walk);
  };
  walk(tree);
  const badges = await shownBadges(
    prisma,
    farmId,
    nodes.map((n) => n.id),
  );
  for (const node of nodes)
    Object.assign(node, badges.get(node.id) ?? NO_BADGES);
  return tree;
}
