import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { STARTER_FEED_CATALOGUE } from '../domain/starter-feed-catalogue';

type Client = Prisma.TransactionClient | PrismaClient;

/**
 * Creates the starter feed catalogue as zero-stock inventory `FeedItem`s (with a `NutritionProfile` and
 * a reference price) for one farm. Plain data, no admin catalogue: the farm owns and can edit these
 * rows like any other item. Idempotent — an item whose name (case-insensitive) already exists on the
 * farm (archived ones included) is skipped, so it is safe to run for a new farm at creation, from the
 * one-off backfill for existing farms, and from `pnpm seed`.
 *
 * Cost: one read + two `createMany` calls per farm (about 15 rows); no job, no new infrastructure.
 * Returns the number of items created.
 */
export async function seedStarterFeedItems(
  client: Client,
  farmId: string,
  createdBy: string,
): Promise<number> {
  const kg = await client.unit.findFirst({
    where: { symbol: 'kg', farmId: null },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  if (!kg) return 0; // unit catalogue not seeded yet — nothing sensible to create

  const existing = await client.feedItem.findMany({
    where: { farmId },
    select: { name: true },
  });
  const taken = new Set(existing.map((e) => e.name.trim().toLowerCase()));
  const missing = STARTER_FEED_CATALOGUE.filter(
    (d) => !taken.has(d.nameEn.trim().toLowerCase()),
  );
  if (missing.length === 0) return 0;

  const rows = missing.map((d) => ({
    def: d,
    itemId: randomUUID(),
    profileId: randomUUID(),
  }));
  await client.nutritionProfile.createMany({
    data: rows.map(({ def, profileId }) => ({
      id: profileId,
      farmId,
      dmPct: def.dmPct,
      cpPct: def.cpPct,
      meMjPerKgDm: def.meMjPerKgDm,
      fatPct: def.fatPct,
      ndfPct: def.ndfPct,
      nutritionSource: 'REFERENCE' as const,
      note: def.source,
      createdBy,
    })),
  });
  await client.feedItem.createMany({
    data: rows.map(({ def, itemId, profileId }) => ({
      id: itemId,
      farmId,
      name: def.nameEn,
      feedClass: def.feedClass,
      feedSubType: def.feedSubType,
      unitId: kg.id,
      nutritionProfileId: profileId,
      defaultCostPerUnit: def.pricePerKg,
      createdBy,
    })),
  });
  return rows.length;
}
