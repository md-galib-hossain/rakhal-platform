import { Injectable } from '@nestjs/common';
import {
  HealthCareType,
  HealthCaseStatus,
  HealthTaskStatus,
  PlanEnrollmentStatus,
} from '@prisma/client';
import { FarmClockService } from 'src/common/farm-time/farm-clock.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { activeHerd } from 'src/modules/cattle/domain/herd-scope';
import { cellState, roundBucket, RoundBucket } from '../../domain/health-round';
import { HealthRoundsService } from './health-rounds.service';
import { HealthWithholdingService } from './health-withholding.service';

const OPEN_CASE_STATUSES: HealthCaseStatus[] = [
  HealthCaseStatus.ACTIVE,
  HealthCaseStatus.IMPROVING,
  HealthCaseStatus.WORSENING,
  HealthCaseStatus.STABLE,
];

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
    const [sickCases, work, held] = await Promise.all([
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
    ]);
    return {
      sick: {
        cases: sickCases.length,
        animals: new Set(sickCases.map((c) => c.cattleId)).size,
      },
      work,
      withholding: {
        animals: held.length,
        milk: held.filter((a) => a.milkHeld).length,
        meat: held.filter((a) => a.meatHeld).length,
      },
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
          status: {
            in: [
              HealthTaskStatus.PENDING,
              HealthTaskStatus.RESCHEDULED,
              HealthTaskStatus.OVERDUE,
            ],
          },
          cattle: activeHerd(farmId),
        },
        select: {
          id: true,
          status: true,
          dueDateTime: true,
          healthCase: { select: { status: true, deletedAt: true } },
          planEnrollment: { select: { status: true, deletedAt: true } },
        },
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
      const run = task.healthCase ?? task.planEnrollment;
      const live =
        !run ||
        (run.deletedAt === null &&
          (task.healthCase
            ? OPEN_CASE_STATUSES.includes(task.healthCase.status)
            : task.planEnrollment?.status === PlanEnrollmentStatus.ACTIVE));
      const { state } = cellState({ ...task, live }, timezone, now);
      if (state === 'overdue') work.late += 1;
      else if (state === 'today') work.today += 1;
      else if (state === 'upcoming') work.later += 1;
    }
    return work;
  }
}
