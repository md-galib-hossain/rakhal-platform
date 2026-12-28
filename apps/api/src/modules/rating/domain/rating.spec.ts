import { PART_MAX, severityOf } from './aqr-rules';
import { AnimalFacts, expectedLitres, rateAnimal } from './rate-animal';
import { AnimalRating } from './rate-animal';
import { milkStreak, rateFarm } from './rate-farm';

const NOW = new Date('2026-12-27T06:00:00Z');
const TODAY = new Date('2026-12-27T00:00:00Z');
const ago = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const dayAgo = (d: number) => new Date(TODAY.getTime() - d * 86_400_000);

const cow = (over: Partial<AnimalFacts> = {}): AnimalFacts => ({
  category: 'COW',
  dateOfBirth: ago(1800),
  lactation: { startDate: ago(90), ended: false, number: 3 },
  milk: {
    days: 30,
    litres: 30 * 22,
    dropDays: 1,
    firstDay: dayAgo(30),
    lastDay: dayAgo(1),
  },
  sicknesses: [],
  missedCare: 0,
  pregnant: false,
  lastCalvingDate: ago(90),
  failedServices: 0,
  lastAbortionDate: null,
  lastStillbirthDate: null,
  lastDryPeriod: null,
  weight: null,
  colostrumHours: null,
  purchased: false,
  dryTargetDays: 60,
  ...over,
});
const sick = (over = {}) => ({
  id: 's1',
  priority: 'HIGH' as const,
  condition: 'MASTITIS',
  startDate: ago(5),
  closedDate: null as Date | null,
  ...over,
});
const points = (r: AnimalRating, key: string) =>
  r.parts.find((p) => p.key === key)!.points;

describe('AQR rules', () => {
  it('every category adds up to 100', () => {
    for (const parts of Object.values(PART_MAX))
      expect(Object.values(parts).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('a disease has a minimum severity, never a maximum', () => {
    expect(severityOf('LOW', 'MILK_FEVER')).toBe('HIGH');
    expect(severityOf('CRITICAL', 'MASTITIS')).toBe('CRITICAL');
    expect(severityOf('LOW', null)).toBe('LOW');
  });
});

describe('rateAnimal: cows', () => {
  it('score is exactly the sum of the lines shown to the user', () => {
    const r = rateAnimal(cow({ sicknesses: [sick()], missedCare: 1 }), NOW);
    const lines = r.parts.flatMap((p) => p.lines);
    expect(lines.reduce((s, l) => s + l.points, 0)).toBeCloseTo(r.score!, 5);
  });

  it('litres count: more milk, more points; expected milk earns 30', () => {
    const at = (l: number) =>
      points(
        rateAnimal(
          cow({ milk: { ...cow().milk!, litres: 30 * l, dropDays: 0 } }),
          NOW,
        ),
        'milk',
      )!;
    expect(at(25)).toBeGreaterThan(at(18));
    expect(at(2)).toBeLessThan(15);
    expect(at(expectedLitres(60, 89, 3))).toBeCloseTo(40, 1);
    expect(at(80)).toBe(55);
  });

  it('a first-calf cow is judged against less milk', () => {
    expect(expectedLitres(60, 90, 1)).toBeCloseTo(
      expectedLitres(60, 90, 3) * 0.8,
    );
  });

  it('a dry cow keeps the milk points of her last lactation', () => {
    const r = rateAnimal(
      cow({
        lactation: { startDate: ago(340), ended: true, number: 3 },
        milk: {
          days: 280,
          litres: 280 * 16,
          dropDays: 2,
          firstDay: dayAgo(335),
          lastDay: dayAgo(35),
        },
        pregnant: true,
        lastCalvingDate: ago(340),
      }),
      NOW,
    );
    expect(r.parts[0].lines[0].code).toBe('milk_last_lactation');
    expect(r.score).toBeGreaterThan(75);
  });

  it('no score without enough milk records, but the other parts still show', () => {
    const r = rateAnimal(cow({ milk: null }), NOW);
    expect(r.score).toBeNull();
    expect(r.missing).toEqual({
      code: 'few_milk_records',
      params: { logged: 0, needed: 7 },
    });
    expect(points(r, 'health')).toBe(25);
    const fresh = cow({
      milk: null,
      lactation: { startDate: ago(3), ended: false, number: 1 },
    });
    expect(rateAnimal(fresh, NOW).missing!.code).toBe('newly_calved');
  });

  it('sickness costs by severity and fades to nothing after recovery', () => {
    const h = (s: object) =>
      points(rateAnimal(cow({ sicknesses: [sick(s)] }), NOW), 'health');
    expect(h({})).toBe(13);
    expect(h({ closedDate: ago(30) })).toBe(19);
    expect(h({ closedDate: ago(60) })).toBe(25);
    expect(h({ priority: 'LOW', condition: null })).toBe(22);
  });

  it('the same disease again within 90 days costs 1.5 times, whatever the list order', () => {
    const first = sick({ id: 'a', startDate: ago(80), closedDate: ago(70) });
    const again = sick({ id: 'b', startDate: ago(5) });
    for (const sicknesses of [
      [first, again],
      [again, first],
    ])
      expect(points(rateAnimal(cow({ sicknesses }), NOW), 'health')).toBe(7);
  });

  it('health never goes below zero', () => {
    const sicknesses = ['a', 'b', 'c'].map((id) =>
      sick({ id, priority: 'CRITICAL', condition: null }),
    );
    expect(points(rateAnimal(cow({ sicknesses }), NOW), 'health')).toBe(0);
  });

  it.each([
    [60, 20],
    [120, 20],
    [140, 15],
    [200, 10],
    [230, 5],
  ])('%i days since calving, not pregnant: %i breeding points', (d, want) => {
    expect(
      points(rateAnimal(cow({ lastCalvingDate: ago(d) }), NOW), 'breeding'),
    ).toBe(want);
  });

  it('abortion fades over a year, and a running dry period is only judged when too long', () => {
    const b = (o: Partial<AnimalFacts>) =>
      points(rateAnimal(cow(o), NOW), 'breeding');
    expect(b({ lastAbortionDate: NOW })).toBe(15);
    expect(b({ lastAbortionDate: ago(365) })).toBe(20);
    expect(b({ lastDryPeriod: { days: 10, ended: false } })).toBe(20);
    expect(b({ lastDryPeriod: { days: 10, ended: true } })).toBe(16);
    expect(b({ lastDryPeriod: { days: 80, ended: false } })).toBe(19);
  });
});

describe('rateAnimal: young stock and bulls', () => {
  const young = (o: Partial<AnimalFacts>) =>
    cow({ lactation: null, milk: null, lastCalvingDate: null, ...o });

  it('a heifer at her expected weight scores 92', () => {
    const r = rateAnimal(
      young({
        category: 'HEIFER',
        dateOfBirth: ago(365),
        weight: { kg: 200, date: NOW },
      }),
      NOW,
    );
    expect(r.score).toBe(92);
  });

  it('young stock without a recent weight has no score', () => {
    const r = rateAnimal(
      young({
        category: 'HEIFER',
        dateOfBirth: ago(365),
        weight: { kg: 200, date: ago(200) },
      }),
      NOW,
    );
    expect(r.missing!.code).toBe('no_recent_weight');
  });

  it('colostrum: early beats late beats none; a bought calf is not blamed', () => {
    const c = (o: Partial<AnimalFacts>) =>
      points(
        rateAnimal(
          young({ category: 'CALF', dateOfBirth: ago(20), ...o }),
          NOW,
        ),
        'colostrum',
      );
    expect(c({ colostrumHours: 2 })).toBe(20);
    expect(c({ colostrumHours: 12 })).toBe(12);
    expect(c({ colostrumHours: null })).toBe(0);
    expect(c({ purchased: true })).toBe(20);
  });

  it('bulls are not rated', () => {
    const r = rateAnimal(young({ category: null }), NOW);
    expect(r).toMatchObject({
      score: null,
      missing: { code: 'category_not_rated' },
    });
  });
});

describe('what breaks a tie', () => {
  it('milk above the ceiling still separates two cows with equal points', () => {
    const milk = cow().milk!;
    const a = rateAnimal(cow({ milk: { ...milk, litres: 30 * 60 } }), NOW);
    const b = rateAnimal(cow({ milk: { ...milk, litres: 30 * 50 } }), NOW);
    expect(a.score).toBe(b.score);
    expect(a.tie!.merit).toBeGreaterThan(b.tie!.merit);
    expect(a.tie!.records).toBe(30);
  });

  it('a dry cow is not given more record days than a milking cow can have', () => {
    const r = rateAnimal(
      cow({
        lactation: { startDate: ago(400), ended: true, number: 3 },
        milk: {
          days: 300,
          litres: 300 * 15,
          dropDays: 0,
          firstDay: dayAgo(400),
          lastDay: dayAgo(60),
        },
      }),
      NOW,
    );
    expect(r.tie!.records).toBe(30);
  });

  it('young stock: the later weighing counts as better records', () => {
    const at = (d: number) =>
      rateAnimal(
        cow({
          category: 'HEIFER',
          dateOfBirth: ago(400),
          lactation: null,
          milk: null,
          lastCalvingDate: null,
          weight: { kg: 500, date: dayAgo(d) },
        }),
        NOW,
      );
    expect(at(1).tie!.records - at(4).tie!.records).toBe(3);
    expect(at(1).tie!.merit).toBeGreaterThan(1);
  });

  it('no score, no tie data', () => {
    expect(rateAnimal(cow({ milk: null }), NOW).tie).toBeNull();
  });
});

describe('farm rating', () => {
  const logs = (n: number, litres = 100, onTime = true) =>
    Array.from({ length: n }, (_, i) => ({
      day: dayAgo(i + 1),
      litres,
      onTime,
    }));
  const base = {
    today: TODAY,
    animals: 12,
    milkingCows: 10,
    ratings: [rateAnimal(cow(), NOW)],
  };

  it('needs 20 logged days', () => {
    expect(rateFarm({ ...base, milkDays: logs(19) }).score).toBeNull();
    expect(rateFarm({ ...base, milkDays: logs(20) }).score).not.toBeNull();
  });

  it('divides milk by every milking cow, so hiding poor cows does not help', () => {
    expect(rateFarm({ ...base, milkDays: logs(30) }).litresPerCow).toBe(10);
  });

  it('keeps litres per cow fine enough to break a tie', () => {
    const milkDays = logs(30).map((d) => ({ ...d, litres: d.litres + 0.1 }));
    const { litresPerCow } = rateFarm({ ...base, milkDays });
    expect(litresPerCow).toBeGreaterThan(10);
    expect(litresPerCow).toBeLessThan(10.05);
  });

  it('late back-filled days count for nothing', () => {
    const r = rateFarm({ ...base, milkDays: logs(30, 100, false) });
    expect(r).toMatchObject({ score: null, loggedDays: 0, streakDays: 0 });
  });

  it('a streak survives until the end of today and breaks on a gap', () => {
    expect(milkStreak(logs(5), TODAY)).toBe(5);
    const withToday = [...logs(5), { day: TODAY, litres: 1, onTime: true }];
    expect(milkStreak(withToday, TODAY)).toBe(6);
    expect(
      milkStreak(
        logs(5).filter((_, i) => i !== 2),
        TODAY,
      ),
    ).toBe(2);
  });
});
