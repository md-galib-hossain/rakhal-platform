import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { ANIMAL_BADGE_CODES } from './badge.service';

/** The earned badges each animal shows, in a fixed order. One read for any number of animals. */
export async function shownBadgeCodes(
  prisma: PrismaService,
  farmId: string,
  cattleIds: readonly string[],
): Promise<Map<string, string[]>> {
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
      const earned = new Set((row.ratingBadges ?? []).map((b) => b.code));
      const hidden = new Set(row.hiddenBadgeCodes ?? []);
      return [
        row.id,
        ANIMAL_BADGE_CODES.filter((c) => earned.has(c) && !hidden.has(c)),
      ];
    }),
  );
}

/** Adds `badge_codes` to every animal node of a family tree (any depth; nodes may be shared between branches). */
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
  const codes = await shownBadgeCodes(
    prisma,
    farmId,
    nodes.map((n) => n.id),
  );
  for (const node of nodes) node.badge_codes = codes.get(node.id) ?? [];
  return tree;
}
