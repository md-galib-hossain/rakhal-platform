import { HealthCaseStatus, PlanEnrollmentStatus, Prisma } from '@prisma/client';

/**
 * Cases that happened. Closing a case (by hand, by death, or by its last dose) also sets `deletedAt`; only a case
 * removed as a mistake has `deletedAt` and no `closedDate`. Use for reads about a course, never to pick a case to act on.
 */
export const KEPT_CASE = {
  OR: [{ deletedAt: null }, { closedDate: { not: null } }],
} satisfies Prisma.HealthCaseWhereInput;

/** Steps whose case is open / enrollment is active (or that have neither): the open ones are still work to do. */
export const LIVE_RUN_STEP = {
  OR: [
    { healthCaseId: null, planEnrollmentId: null },
    {
      healthCase: {
        is: {
          deletedAt: null,
          status: {
            in: [
              HealthCaseStatus.ACTIVE,
              HealthCaseStatus.IMPROVING,
              HealthCaseStatus.WORSENING,
              HealthCaseStatus.STABLE,
            ],
          },
        },
      },
    },
    {
      healthCaseId: null,
      planEnrollment: {
        is: { deletedAt: null, status: PlanEnrollmentStatus.ACTIVE },
      },
    },
  ],
} satisfies Prisma.HealthTaskWhereInput;
