import { ActivityLogModule } from '@prisma/client';

/**
 * Animal events that are written to the Activity Log and may change an animal's AQR. They carry **no points**: AQR is
 * computed from the records themselves (ADR-009, `src/modules/rating`), so an event only says "look at her again".
 */
export interface AqrEventDef {
  module: ActivityLogModule;
  title: string;
  /**
   * False when the event cannot change the rating by itself, or runs over whole groups of animals. Those are picked up
   * by the nightly refresh, or as soon as someone opens the score.
   */
  refresh: boolean;
}

export const AQR_EVENTS = {
  animal_registered: {
    module: ActivityLogModule.COW_MANAGEMENT,
    title: 'Animal Registered',
    refresh: false,
  },
  sickness_reported: {
    module: ActivityLogModule.HEALTH_SAFETY,
    title: 'Animal Sickness Reported',
    refresh: true,
  },
  preventive_care_logged: {
    module: ActivityLogModule.HEALTH_SAFETY,
    title: 'Preventive Care Logged',
    refresh: false,
  },
  recovered: {
    module: ActivityLogModule.HEALTH_SAFETY,
    title: 'Animal Recovered',
    refresh: true,
  },
  mortality: {
    module: ActivityLogModule.HEALTH_SAFETY,
    title: 'Animal Mortality',
    refresh: true,
  },
  calving_successful: {
    module: ActivityLogModule.BREEDING,
    title: 'Calving Recorded',
    refresh: true,
  },
  pregnancy_confirmed: {
    module: ActivityLogModule.BREEDING,
    title: 'Pregnancy Confirmed',
    refresh: true,
  },
  treatment_completed: {
    module: ActivityLogModule.HEALTH_SAFETY,
    title: 'Treatment Completed',
    refresh: false,
  },
} satisfies Record<string, AqrEventDef>;

export type AqrEventKey = keyof typeof AQR_EVENTS;
