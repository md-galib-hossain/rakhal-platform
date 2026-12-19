/**
 * One-off, idempotent backfill (M28): gives every EXISTING farm the starter feed catalogue as zero-stock
 * inventory `FeedItem`s (name, class, nutrition profile, reference price — all editable later). New farms
 * get the same items at creation (`FarmService.create`), and `pnpm seed` creates them for the demo farms.
 *
 * Run once after migration `20261219120000_inventory_feed_single_source`:
 *   pnpm ts-node -r tsconfig-paths/register prisma/backfill-starter-feed-items.ts
 * Safe to re-run: an item whose name already exists on the farm (case-insensitive, archived included) is
 * skipped. Farms are processed one at a time in their own transaction. `createdBy` is the farm owner.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { seedStarterFeedItems } from '../src/modules/inventory/application/starter-feed-items';

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  try {
    const farms = await prisma.farm.findMany({
      where: { deletedAt: null },
      select: { id: true, ownerId: true },
      orderBy: { createdAt: 'asc' },
    });
    let created = 0;
    for (const farm of farms) {
      created += await prisma.$transaction((tx) =>
        seedStarterFeedItems(tx, farm.id, farm.ownerId),
      );
    }
    console.log(
      `Starter feed catalogue: ${created} item(s) created across ${farms.length} farm(s).`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
