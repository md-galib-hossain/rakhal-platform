import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { eventApiContext } from 'src/modules/animal-events/application/event-api-context';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import { AqrRatingService } from 'src/modules/rating/application/aqr-rating.service';
import { AQR_EVENTS, AqrEventDef, AqrEventKey } from '../../domain/aqr-events';
import {
  ActivityLogService,
  ActivityTaggedValue,
} from './activity-log.service';

export interface ApplyEventOptions {
  actorId?: string | null;
  actionDetails?: string;
  taggedValues?: ActivityTaggedValue[];
  /** Set false inside a loop over many animals, then call {@link AqrService.refreshAnimals} once. */
  refresh?: boolean;
}

export interface ReverseEventOptions {
  actorId?: string | null;
  actionDetails?: string;
}

/**
 * The bridge between domain events and AQR (ADR-009). Feature modules call `applyEvent(...)` after their own write has
 * committed; this records the immutable Activity Log entry and, when the event can matter, has the animal re-rated from
 * her records. No points are added or taken here.
 */
@Injectable()
export class AqrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activityLog: ActivityLogService,
    private readonly ratings: AqrRatingService,
  ) {}

  async applyEvent(
    farmId: string,
    cattleId: string,
    eventKey: AqrEventKey,
    options: ApplyEventOptions = {},
  ): Promise<void> {
    // RAKHAL-481: a HISTORICAL entry leaves no log entry; the nightly refresh still reads the record itself.
    if (eventApiContext()?.historical) return;
    const def: AqrEventDef = AQR_EVENTS[eventKey];
    const cattle = await this.cattle(farmId, cattleId);
    const label = cattle.name ?? cattle.tagNumber;
    await this.activityLog.record({
      farmId,
      module: def.module,
      eventTitle: def.title,
      actionDetails: options.actionDetails ?? `${def.title} for [${label}].`,
      actorId: options.actorId ?? null,
      relatedCattleId: cattleId,
      taggedValues: options.taggedValues ?? tags(cattle),
    });
    if (def.refresh && options.refresh !== false)
      await this.refreshAnimals(farmId, [cattleId]);
  }

  /**
   * Logs that an earlier event was undone (a voided dose, a corrected diagnosis). Append-only: the source entry is never
   * touched. The caller has already corrected the record, so re-rating is all the score needs.
   */
  async reverseEvent(
    farmId: string,
    cattleId: string,
    activityLogId: string,
    options: ReverseEventOptions = {},
  ): Promise<void> {
    const source = await this.prisma.activityLog.findFirst({
      where: { id: activityLogId, farmId, relatedCattleId: cattleId },
      select: { module: true, eventTitle: true },
    });
    if (!source) throw new NotFoundException('Activity log entry not found');
    const cattle = await this.cattle(farmId, cattleId);
    await this.activityLog.record({
      farmId,
      module: source.module,
      eventTitle: `Reversal: ${source.eventTitle}`,
      actionDetails:
        options.actionDetails ??
        `Reversed ${source.eventTitle} for [${cattle.name ?? cattle.tagNumber}].`,
      actorId: options.actorId ?? null,
      relatedCattleId: cattleId,
      taggedValues: tags(cattle),
    });
    await this.refreshAnimals(farmId, [cattleId]);
  }

  refreshAnimals(farmId: string, cattleIds: string[]): Promise<void> {
    return this.ratings.refreshAnimals(farmId, cattleIds);
  }

  /** Mean score of the rated animals in the herd (AQR-03); null while none is rated. */
  async herdAqr(farmId: string): Promise<number | null> {
    const { _avg } = await this.prisma.cattle.aggregate({
      where: { ...activeHerd(farmId), aqrScore: { not: null } },
      _avg: { aqrScore: true },
    });
    return _avg.aqrScore === null ? null : Math.round(_avg.aqrScore * 10) / 10;
  }

  private async cattle(farmId: string, id: string) {
    const cattle = await this.prisma.cattle.findFirst({
      where: { id, farmId },
      select: { name: true, tagNumber: true },
    });
    if (!cattle) throw new NotFoundException('Cattle not found');
    return cattle;
  }
}

const tags = (c: { name: string | null; tagNumber: string }) => [
  { key: 'cattle', value: c.name ?? c.tagNumber },
  { key: 'tag', value: c.tagNumber },
];
