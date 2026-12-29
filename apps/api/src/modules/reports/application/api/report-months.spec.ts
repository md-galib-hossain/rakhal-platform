import {
  finishedMonths,
  isReportableMonth,
  monthReportPeriod,
} from './report-months';

const TZ = 'Asia/Dhaka';
const NOW = new Date('2026-12-29T10:00:00Z');

describe('finishedMonths', () => {
  it('lists finished months from the creation month, newest first, across a year', () => {
    expect(finishedMonths(new Date('2025-11-20T00:00:00Z'), NOW, TZ)).toEqual([
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
      '2026-07',
      '2026-06',
      '2026-05',
      '2026-04',
      '2026-03',
      '2026-02',
      '2026-01',
      '2025-12',
      '2025-11',
    ]);
  });

  it('is empty for a farm created this month', () => {
    expect(finishedMonths(new Date('2026-12-01T00:00:00Z'), NOW, TZ)).toEqual(
      [],
    );
  });

  it('stops at 36 months', () => {
    const months = finishedMonths(new Date('2015-01-01T00:00:00Z'), NOW, TZ);
    expect(months).toHaveLength(36);
    expect(months.at(-1)).toBe('2023-12');
  });

  it('uses the farm-local month for both ends', () => {
    // 30 Nov 20:00Z is already 1 Dec in Dhaka.
    const late = new Date('2026-11-30T20:00:00Z');
    expect(finishedMonths(new Date('2026-10-31T20:00:00Z'), late, TZ)).toEqual([
      '2026-11',
    ]);
  });
});

describe('isReportableMonth', () => {
  const created = new Date('2026-03-10T00:00:00Z');
  it.each([
    ['2026-03', true],
    ['2026-11', true],
    ['2026-12', false],
    ['2027-01', false],
    ['2026-02', false],
    ['2026-13', false],
    ['2026-1', false],
    ['2026-11-01', false],
    ['', false],
  ])('%s -> %s', (month, expected) => {
    expect(isReportableMonth(month, created, NOW, TZ)).toBe(expected);
  });
});

describe('monthReportPeriod', () => {
  it('covers the whole farm-local month', () => {
    expect(monthReportPeriod('2028-02', TZ)).toMatchObject({
      startDate: '2028-02-01',
      endDate: '2028-02-29',
      start: '2028-01-31T18:00:00.000Z',
      end: '2028-02-29T18:00:00.000Z',
      label: 'February 2028',
    });
  });
});
