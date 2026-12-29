import {
  decideScheduledRuns,
  withinFinalizationWindow,
  type DecideScheduledRunsInput,
} from './decide-scheduled-runs';

const FARM = `c${'a'.repeat(24)}`;
const OLD_FARM = new Date('2020-01-01T00:00:00Z');

const base = (
  over: Partial<DecideScheduledRunsInput>,
): DecideScheduledRunsInput => ({
  farmId: FARM,
  now: new Date('2026-10-24T10:00:00Z'),
  farmTimezone: 'Asia/Dhaka',
  farmCreatedAt: OLD_FARM,
  templates: { MONTHLY: { version: 1 } },
  ...over,
});

const starts = (r: ReturnType<typeof decideScheduledRuns>) =>
  r.due.map((d) => d.period.startDate);

describe('decideScheduledRuns', () => {
  it('returns the current closed month and the previous one, newest first', () => {
    const r = decideScheduledRuns(base({}));
    expect(starts(r)).toEqual(['2026-09-01', '2026-08-01']);
    expect(r.due.map((d) => d.type)).toEqual(['MONTHLY', 'MONTHLY']);
    expect(r.due[0].scheduledKey).toBe(`${FARM}:MONTHLY:2026-09-01:v1`);
  });

  it('reports the period just outside the window as a missed candidate, not as due', () => {
    const r = decideScheduledRuns(base({}));
    expect(r.missedCandidates).toEqual([
      { type: 'MONTHLY', periodStartDate: '2026-07-01' },
    ]);
  });

  it('schedules nothing without a monthly template', () => {
    expect(decideScheduledRuns(base({ templates: {} })).due).toEqual([]);
  });

  it('uses the template version in the scheduled key', () => {
    const r = decideScheduledRuns(
      base({ templates: { MONTHLY: { version: 3 } } }),
    );
    expect(r.due[0].scheduledKey).toBe(`${FARM}:MONTHLY:2026-09-01:v3`);
  });

  it('skips periods that ended before the farm existed, with no missed candidate', () => {
    const r = decideScheduledRuns(
      base({ farmCreatedAt: new Date('2026-09-15T00:00:00Z') }),
    );
    expect(starts(r)).toEqual(['2026-09-01']);
    expect(r.missedCandidates).toEqual([]);
  });

  it('a brand-new farm gets nothing', () => {
    const now = new Date('2026-10-24T10:00:00Z');
    expect(decideScheduledRuns(base({ farmCreatedAt: now })).due).toEqual([]);
  });

  describe('farm-local month boundary', () => {
    const newest = (farmTimezone: string, now: string) =>
      starts(
        decideScheduledRuns(base({ farmTimezone, now: new Date(now) })),
      )[0];

    it('Pacific/Kiritimati (UTC+14) is in the next month while UTC is not', () => {
      const tz = 'Pacific/Kiritimati';
      expect(newest(tz, '2026-10-31T10:00:00Z')).toBe('2026-10-01');
      expect(newest(tz, '2026-10-31T09:59:59Z')).toBe('2026-09-01');
    });

    it('America/New_York is due at its own offset across DST', () => {
      const tz = 'America/New_York';
      // 1 Nov 00:00 is still daylight time (04:00Z); 1 Mar 00:00 is standard time (05:00Z).
      expect(newest(tz, '2026-11-01T04:00:00Z')).toBe('2026-10-01');
      expect(newest(tz, '2026-11-01T03:59:59Z')).toBe('2026-09-01');
      expect(newest(tz, '2026-03-01T05:00:00Z')).toBe('2026-02-01');
      expect(newest(tz, '2026-03-01T04:59:59Z')).toBe('2026-01-01');
    });
  });

  describe('month and year ends', () => {
    it('crosses the year boundary (Jan -> previous December)', () => {
      const r = decideScheduledRuns(
        base({ now: new Date('2027-01-03T10:00:00Z') }),
      );
      expect(starts(r)).toEqual(['2026-12-01', '2026-11-01']);
    });
    it('handles February (28 days) and leap February (29 days)', () => {
      const plain = decideScheduledRuns(
        base({ now: new Date('2026-03-01T10:00:00Z') }),
      );
      const p = plain.due.find((d) => d.type === 'MONTHLY')!.period;
      expect([p.startDate, p.endDate]).toEqual(['2026-02-01', '2026-02-28']);
      const leap = decideScheduledRuns(
        base({ now: new Date('2028-03-01T10:00:00Z') }),
      );
      const l = leap.due.find((d) => d.type === 'MONTHLY')!.period;
      expect([l.startDate, l.endDate]).toEqual(['2028-02-01', '2028-02-29']);
    });
    it('month is due at local midnight of the 1st, not before', () => {
      // Dhaka: 1 Nov 00:00 = 31 Oct 18:00Z
      const on = decideScheduledRuns(
        base({ now: new Date('2026-10-31T18:00:00Z') }),
      );
      expect(starts(on)[0]).toBe('2026-10-01');
      const before = decideScheduledRuns(
        base({ now: new Date('2026-10-31T17:59:59Z') }),
      );
      expect(starts(before)[0]).toBe('2026-09-01');
    });
  });

  it('honours a custom catch-up window', () => {
    const r = decideScheduledRuns(base({ catchUpPeriods: 3 }));
    expect(starts(r)).toEqual(['2026-09-01', '2026-08-01', '2026-07-01']);
  });

  it('throws on an invalid timezone so the sweep can count a farm error', () => {
    expect(() =>
      decideScheduledRuns(base({ farmTimezone: 'Nope/Zone' })),
    ).toThrow();
  });
});

describe('withinFinalizationWindow', () => {
  const run = new Date('2026-10-19T00:00:00Z');
  it('is true before run + wait and false at/after', () => {
    expect(
      withinFinalizationWindow(new Date('2026-10-19T05:59:59Z'), run, 6),
    ).toBe(true);
    expect(
      withinFinalizationWindow(new Date('2026-10-19T06:00:00Z'), run, 6),
    ).toBe(false);
  });
  it('treats missing / invalid / non-positive waits as no waiting', () => {
    for (const w of [undefined, null, NaN, -3, 0, '6']) {
      expect(withinFinalizationWindow(run, run, w)).toBe(false);
    }
  });
});
