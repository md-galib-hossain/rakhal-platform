import { Injectable } from '@nestjs/common';
import {
  HealthActionType,
  HealthCareType,
  HealthCaseStatus,
  HealthPlanCategory,
  HealthTaskStatus,
} from '@prisma/client';
import { FarmClockService } from 'src/common/farm-time/farm-clock.service';
import { localDateIso } from 'src/common/farm-time/farm-time';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import { farmDayEnd } from '../../domain/health-farm-day';
import { cellState, roundBucket, RoundBucket } from '../../domain/health-round';
import { HealthRoundsService } from './health-rounds.service';
import { HealthWithholdingService } from './health-withholding.service';
import { LIVE_RUN_STEP } from '../case-scope';

const OPEN_CASE_STATUSES: HealthCaseStatus[] = [
  HealthCaseStatus.ACTIVE,
  HealthCaseStatus.IMPROVING,
  HealthCaseStatus.WORSENING,
  HealthCaseStatus.STABLE,
];

/** "Due soon" on the cards: anything late, plus this many days ahead. */
const DUE_WINDOW_DAYS = 7;

/** The numbers on top of the Healthcare screen, all "today" in the farm's timezone. */
@Injectable()
export class HealthSummaryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: FarmClockService,
    private readonly rounds: HealthRoundsService,
    private readonly withholdings: HealthWithholdingService,
  ) {}

  async getSummary(farmId: string) {
    const [sickCases, work, held, animals, due] = await Promise.all([
      this.prisma.healthCase.findMany({
        where: {
          farmId,
          careType: HealthCareType.CURATIVE,
          status: { in: OPEN_CASE_STATUSES },
          deletedAt: null,
          cattle: activeHerd(farmId),
        },
        select: { cattleId: true },
      }),
      this.work(farmId),
      this.withholdings.heldAnimals(farmId),
      this.prisma.cattle.count({ where: activeHerd(farmId) }),
      this.due(farmId),
    ]);
    const sickAnimals = new Set(sickCases.map((c) => c.cattleId)).size;
    const healthy = Math.max(animals - sickAnimals, 0);
    return {
      sick: {
        cases: sickCases.length,
        animals: sickAnimals,
      },
      /** "Healthy" means no open sickness case, not "examined". */
      herd: {
        animals,
        healthy,
        healthyPct: animals ? Math.round((healthy / animals) * 100) : null,
      },
      due,
      work,
      withholding: {
        animals: held.length,
        milk: held.filter((a) => a.milkHeld).length,
        meat: held.filter((a) => a.meatHeld).length,
      },
    };
  }

  /** Animals with a vaccination or deworming step that is late or falls due within the window. */
  private async due(farmId: string) {
    const timezone = await this.clock.timezone(farmId);
    const until = farmDayEnd(
      localDateIso(
        timezone,
        new Date(Date.now() + DUE_WINDOW_DAYS * 24 * 60 * 60 * 1000),
      ),
      timezone,
    );
    const kinds = [
      HealthActionType.VACCINATION,
      HealthActionType.DEWORMING,
    ] as const;
    const tasks = await this.prisma.healthTask.findMany({
      where: {
        farmId,
        deletedAt: null,
        status: {
          in: [
            HealthTaskStatus.PENDING,
            HealthTaskStatus.RESCHEDULED,
            HealthTaskStatus.OVERDUE,
          ],
        },
        dueDateTime: { lte: until },
        cattle: activeHerd(farmId),
        AND: [
          LIVE_RUN_STEP,
          {
            OR: [
              { taskType: { in: [...kinds] } },
              {
                healthPlan: {
                  category: {
                    in: [
                      HealthPlanCategory.VACCINATION,
                      HealthPlanCategory.DEWORMING,
                    ],
                  },
                },
              },
            ],
          },
        ],
      },
      select: {
        cattleId: true,
        taskType: true,
        healthPlan: { select: { category: true } },
      },
    });
    const animals = (kind: 'VACCINATION' | 'DEWORMING') =>
      new Set(
        tasks
          .filter((t) => t.taskType === kind || t.healthPlan?.category === kind)
          .map((t) => t.cattleId),
      ).size;
    return {
      animals: new Set(tasks.map((t) => t.cattleId)).size,
      vaccination: animals('VACCINATION'),
      deworming: animals('DEWORMING'),
    };
  }

  /** One per round, plus one per open step that no round holds (a step added by hand to a case). */
  private async work(farmId: string): Promise<Record<RoundBucket, number>> {
    const [{ rows, taskIds }, timezone, tasks] = await Promise.all([
      this.rounds.allRounds(farmId),
      this.clock.timezone(farmId),
      this.prisma.healthTask.findMany({
        where: {
          farmId,
          deletedAt: null,
          ...LIVE_RUN_STEP,
          status: {
            in: [
              HealthTaskStatus.PENDING,
              HealthTaskStatus.RESCHEDULED,
              HealthTaskStatus.OVERDUE,
            ],
          },
          cattle: activeHerd(farmId),
        },
        select: { id: true, status: true, dueDateTime: true },
      }),
    ]);

    const work = { late: 0, today: 0, later: 0 };
    for (const row of rows) {
      const bucket = roundBucket(row);
      if (bucket) work[bucket] += 1;
    }
    const now = new Date();
    for (const task of tasks) {
      if (taskIds.has(task.id)) continue;
      const { state } = cellState({ ...task, live: true }, timezone, now);
      if (state === 'overdue') work.late += 1;
      else if (state === 'today') work.today += 1;
      else if (state === 'upcoming') work.later += 1;
    }
    return work;
  }
}
