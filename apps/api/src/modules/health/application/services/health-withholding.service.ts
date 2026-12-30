import { Injectable } from '@nestjs/common';
import { SafetyWithdrawalStatus } from '@prisma/client';
import {
  CursorPage,
  CursorPayload,
  decodeCursor,
  encodeCursor,
} from 'src/common/pagination';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import type { WithholdingQueryDto } from '../../presentation/dto/health-withholding.dto';

export interface WithholdingAnimal {
  cattle: { id: string; name: string | null; tagNumber: string };
  milkHeld: boolean;
  meatHeld: boolean;
  milkUntil: Date | null;
  meatUntil: Date | null;
  releasable: boolean;
  withdrawalIds: string[];
}

const later = (a: Date | null, b: Date | null): Date | null =>
  !a || (b && b > a) ? b : a;

/**
 * Milk / meat holds per animal. A withdrawal holds until it is released, so one past its date still counts (it only
 * turns `releasable`). Case state plays no part: a recovered animal stays listed.
 */
@Injectable()
export class HealthWithholdingService {
  constructor(private readonly prisma: PrismaService) {}

  async heldAnimals(farmId: string): Promise<WithholdingAnimal[]> {
    const rows = await this.prisma.safetyWithdrawal.findMany({
      where: {
        farmId,
        status: {
          in: [
            SafetyWithdrawalStatus.ACTIVE,
            SafetyWithdrawalStatus.READY_FOR_RELEASE,
          ],
        },
        cattle: activeHerd(farmId),
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        milkWithdrawalUntil: true,
        meatWithdrawalUntil: true,
        cattle: { select: { id: true, name: true, tagNumber: true } },
      },
    });

    const animals = new Map<string, WithholdingAnimal>();
    for (const row of rows) {
      const animal = animals.get(row.cattle.id) ?? {
        cattle: row.cattle,
        milkHeld: false,
        meatHeld: false,
        milkUntil: null,
        meatUntil: null,
        releasable: false,
        withdrawalIds: [],
      };
      animal.milkUntil = later(animal.milkUntil, row.milkWithdrawalUntil);
      animal.meatUntil = later(animal.meatUntil, row.meatWithdrawalUntil);
      animal.milkHeld = animal.milkUntil !== null;
      animal.meatHeld = animal.meatUntil !== null;
      animal.withdrawalIds.push(row.id);
      animals.set(row.cattle.id, animal);
    }

    const now = new Date();
    return [...animals.values()].map((animal) => ({
      ...animal,
      releasable: (later(animal.milkUntil, animal.meatUntil) ?? now) <= now,
    }));
  }

  async list(
    farmId: string,
    query: WithholdingQueryDto,
  ): Promise<CursorPage<WithholdingAnimal>> {
    const key = (animal: WithholdingAnimal): CursorPayload => {
      const until =
        query.kind === 'milk'
          ? animal.milkUntil
          : query.kind === 'meat'
            ? animal.meatUntil
            : later(animal.milkUntil, animal.meatUntil);
      return { id: animal.cattle.id, until: until?.toISOString() ?? '' };
    };
    const compare = (a: CursorPayload, b: CursorPayload) =>
      String(a.until).localeCompare(String(b.until)) ||
      a.id.localeCompare(b.id);

    const rows = (await this.heldAnimals(farmId))
      .filter(
        (animal) =>
          !query.kind ||
          (query.kind === 'milk' ? animal.milkHeld : animal.meatHeld),
      )
      .sort((a, b) => compare(key(a), key(b)));

    let start = 0;
    if (query.cursor) {
      const after = decodeCursor(query.cursor);
      const index = rows.findIndex((row) => compare(key(row), after) > 0);
      start = index === -1 ? rows.length : index;
    }
    const items = rows.slice(start, start + query.limit);
    return {
      items,
      meta: {
        count: items.length,
        limit: query.limit,
        hasNextPage: start + query.limit < rows.length,
        hasPreviousPage: Boolean(query.cursor),
        startCursor: items.length ? encodeCursor(key(items[0])) : null,
        endCursor: items.length
          ? encodeCursor(key(items[items.length - 1]))
          : null,
      },
    };
  }
}
