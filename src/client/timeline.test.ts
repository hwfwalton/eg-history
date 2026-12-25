import { describe, expect, it } from 'vitest';
import type { SessionView } from '../types.ts';
import { dayNumber } from './format.ts';
import { stripScale } from './scale.ts';
import type { StripScale } from './scale.ts';
import { layoutTimeline, nearestDot } from './timeline.ts';

/** The site's time axis for a made-up record that began on `first`, seen on `today`. */
function axisOf(first: string, today: string): StripScale {
  const row: SessionView = { date: first, day: 'Saturday', status: 'Played', games: [], planned: [], styles: [], auto: false };
  const axis = stripScale({ sessions: [row], games: [], today });
  if (!axis) throw new Error('no axis');
  return axis;
}

/** 1,000 days, so a day is a tenth of a percent: the 15th of May 2023 is day 499. */
const AXIS = axisOf('2022-01-01', '2024-09-27');

describe('layoutTimeline: years', () => {
  it('gives each year its share of the axis and its sessions', () => {
    const { years } = layoutTimeline(['2022-04-02', '2022-04-09', '2023-06-10', '2024-02-03'], AXIS);
    expect(AXIS.end - AXIS.start).toBe(1000);
    expect(years.map((year) => year.year)).toEqual([2022, 2023, 2024]);
    expect(years.map((year) => Math.round(year.grow * 1000))).toEqual([365, 365, 270]);
    expect(years.reduce((sum, year) => sum + year.grow, 0)).toBeCloseTo(1, 10);
    expect(years.map((year) => year.count)).toEqual([2, 1, 1]);
    expect(years.map((year) => year.sliver)).toEqual([false, false, false]);
  });

  it('counts nothing for a year without sessions', () => {
    expect(layoutTimeline(['2022-04-02', '2024-02-03'], AXIS).years.map((year) => year.count)).toEqual([1, 0, 1]);
  });

  it('calls a year with under 7% of the axis a sliver', () => {
    // A year that has only just begun: 19 days of nearly three years.
    const axis = axisOf('2022-03-05', '2025-01-20');
    const begun = layoutTimeline(['2022-04-02'], axis).years;
    expect(begun.map((year) => year.sliver)).toEqual([false, false, false, true]);
    expect(begun.at(-1)?.grow).toBeCloseTo(19 / (axis.end - axis.start), 10);
    // A record that began in December.
    const late = layoutTimeline(['2022-12-24'], axisOf('2022-12-20', '2024-09-27')).years;
    expect(late.map((year) => year.sliver)).toEqual([true, false, false]);
  });

  it('draws the line at 7%', () => {
    // 1,033 days and then the new year's own: 72 of 1,105 are 6.5%, 84 of 1,117 are 7.5%.
    const newest = (today: string) => layoutTimeline(['2022-04-02'], axisOf('2022-03-05', today)).years.at(-1);
    expect(newest('2025-03-14')?.grow).toBeCloseTo(72 / 1105, 10);
    expect(newest('2025-03-14')?.sliver).toBe(true);
    expect(newest('2025-03-26')?.grow).toBeCloseTo(84 / 1117, 10);
    expect(newest('2025-03-26')?.sliver).toBe(false);
  });

  it('calls only a year at an end of the axis a sliver, however long the record', () => {
    // Twenty years: a whole one is 5% of the axis.
    const { years } = layoutTimeline(['2005-04-02'], axisOf('2005-01-01', '2024-12-31'));
    expect(years).toHaveLength(20);
    expect(years.filter((year) => year.sliver).map((year) => year.year)).toEqual([2005, 2024]);
  });

  it('labels every year of up to eight on a narrow card, then every second, counted back from the newest', () => {
    const labelled = (first: string, today: string) =>
      layoutTimeline([], axisOf(first, today))
        .years.filter((year) => year.labelled)
        .map((year) => year.year);
    expect(labelled('2017-01-01', '2024-12-31')).toEqual([2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024]);
    expect(labelled('2016-01-01', '2024-12-31')).toEqual([2016, 2018, 2020, 2022, 2024]);
    // A year that has only just begun has no room for a label there: the count starts at the one before it.
    expect(labelled('2016-01-01', '2025-01-20')).toEqual([2016, 2018, 2020, 2022, 2024]);
    expect(labelled('2022-01-01', '2025-01-20')).toEqual([2022, 2023, 2024]);
  });

  it('gives each year and month its share of an axis of six and a half years', () => {
    const axis = axisOf('2020-06-13', '2026-12-23');
    const { years, dots, month } = layoutTimeline(['2020-09-26'], axis);
    expect(axis.end - axis.start).toBe(2384);
    expect(years.map((year) => Math.round(year.grow * 2384))).toEqual([202, 365, 365, 365, 366, 365, 356]);
    expect((dots[0]?.x ?? 0) * 100).toBeCloseTo(3.94, 2);
    expect(month).toBeCloseTo(1.277, 3);
  });
});

describe('layoutTimeline: dots', () => {
  it('puts every session at the 15th of its month', () => {
    const { dots } = layoutTimeline(['2022-02-05', '2023-05-20', '2024-06-29'], AXIS);
    expect(dots.map((dot) => dot.x)).toEqual([0.045, 0.499, 0.896]);
    expect(dots.map((dot) => dot.x)).toEqual(['2022-02-15', '2023-05-15', '2024-06-15'].map((date) => AXIS.at(dayNumber(date))));
  });

  it('puts a session at the 15th even when the axis begins after it or ends before it', () => {
    // Moved to the end of the axis, it would run into the month beside it.
    const axis = axisOf('2022-03-20', '2025-08-05');
    const days = axis.end - axis.start;
    const { dots, month } = layoutTimeline(['2022-03-26', '2022-04-02', '2025-07-05', '2025-08-02'], axis);
    expect(dots.map((dot) => Math.round(dot.x * days))).toEqual([-5, 26, days - 21, days + 10]);
    expect(((dots[1]?.x ?? 0) - (dots[0]?.x ?? 0)) * 100).toBeGreaterThan(month * 0.9);
    expect(((dots[3]?.x ?? 0) - (dots[2]?.x ?? 0)) * 100).toBeGreaterThan(month * 0.9);
  });

  it('goes past the axis by a hundredth of it at most, however short the record', () => {
    // A record of eleven days, begun after the 15th of one month and seen before the 15th of the next.
    const { dots } = layoutTimeline(['2022-03-26', '2022-04-02'], axisOf('2022-03-25', '2022-04-05'));
    expect(dots.map((dot) => dot.x)).toEqual([-0.01, 1.01]);
  });

  it('stacks the sessions of a month, and starts again in the next', () => {
    const { dots } = layoutTimeline(['2022-04-02', '2022-04-09', '2022-04-30', '2022-05-07', '2023-04-08'], AXIS);
    expect(dots.map((dot) => dot.level)).toEqual([0, 1, 2, 0, 0]);
    expect(dots[0]?.x).toBe(dots[2]?.x);
    expect(dots[3]?.x).toBeGreaterThan(dots[2]?.x ?? 1);
  });

  it('is tall enough for one dot, for four, or for the fullest month', () => {
    expect(layoutTimeline(['2023-05-20'], AXIS).stack).toBe(1);
    expect(layoutTimeline(['2022-04-02', '2023-05-20'], AXIS).stack).toBe(4);
    expect(layoutTimeline(['2022-04-02', '2022-04-09', '2022-04-16'], AXIS).stack).toBe(4);
    expect(layoutTimeline(['2022-04-01', '2022-04-02', '2022-04-09', '2022-04-16', '2022-04-23', '2023-05-20'], AXIS).stack).toBe(5);
  });

  it('follows the length of the axis with the size of a month', () => {
    expect(layoutTimeline(['2023-05-20'], AXIS).month).toBeCloseTo(3.04375, 10);
  });

  it('copes with no sessions at all', () => {
    const empty = layoutTimeline([], AXIS);
    expect(empty.dots).toEqual([]);
    expect(empty.flags).toEqual([]);
    expect(empty.tight).toBe(false);
    expect(empty.stack).toBe(1);
  });
});

describe('layoutTimeline: flags', () => {
  it('centres the flag of a single session in the middle', () => {
    const { flags, tight } = layoutTimeline(['2023-05-20'], AXIS);
    expect(flags).toEqual([{ date: '2023-05-20', x: 0.499, side: 'centre', row: 0, under: 1 }]);
    expect(tight).toBe(false);
  });

  it('opens it to the right near the start and to the left near the end', () => {
    expect(layoutTimeline(['2022-02-05'], AXIS).flags).toEqual([{ date: '2022-02-05', x: 0.045, side: 'right', row: 0, under: 1 }]);
    expect(layoutTimeline(['2024-06-08'], AXIS).flags).toEqual([{ date: '2024-06-08', x: 0.896, side: 'left', row: 0, under: 1 }]);
    // The limits themselves: under 26% opens right, up to 74% is centred.
    expect(layoutTimeline(['2022-09-10'], AXIS).flags[0]?.side).toBe('right');
    expect(layoutTimeline(['2022-10-08'], AXIS).flags[0]?.side).toBe('centre');
    expect(layoutTimeline(['2023-12-09'], AXIS).flags[0]?.side).toBe('centre');
    expect(layoutTimeline(['2024-01-06'], AXIS).flags[0]?.side).toBe('left');
  });

  it('lets two flags far apart face each other', () => {
    const { flags, tight } = layoutTimeline(['2022-02-05', '2023-05-20', '2024-06-08'], AXIS);
    expect(flags.map((flag) => [flag.date, flag.side, flag.row])).toEqual([
      ['2022-02-05', 'right', 0],
      ['2024-06-08', 'left', 0],
    ]);
    expect(tight).toBe(false);
  });

  it('turns two flags in the middle back to back', () => {
    const { flags, tight } = layoutTimeline(['2022-10-08', '2023-05-20'], AXIS);
    expect(flags.map((flag) => [flag.side, flag.row])).toEqual([
      ['left', 0],
      ['right', 0],
    ]);
    expect(tight).toBe(false);
  });

  it('puts the first flag on the second line when both open left and are close', () => {
    const { flags, tight } = layoutTimeline(['2023-12-09', '2024-06-08'], AXIS);
    expect(tight).toBe(true);
    expect(flags.map((flag) => [flag.side, flag.row])).toEqual([
      ['left', 1],
      ['left', 0],
    ]);
  });

  it('puts the last flag on the second line when both open right and are close', () => {
    const { flags, tight } = layoutTimeline(['2022-02-05', '2022-06-11'], AXIS);
    expect(tight).toBe(true);
    expect(flags.map((flag) => [flag.side, flag.row])).toEqual([
      ['right', 0],
      ['right', 1],
    ]);
  });

  it('keeps them on one line when they are 28% of the axis or more apart', () => {
    // 27.3% apart, then 30.4%.
    expect(layoutTimeline(['2022-01-08', '2022-10-08'], AXIS).tight).toBe(true);
    const apart = layoutTimeline(['2022-01-08', '2022-11-12'], AXIS);
    expect(apart.tight).toBe(false);
    expect(apart.flags.map((flag) => [flag.side, flag.row])).toEqual([
      ['right', 0],
      ['right', 0],
    ]);
    // The same two dates, 273 days apart, on an axis of 982 days (27.8%) and of 968 (28.2%).
    const dates = ['2022-01-08', '2022-10-08'];
    expect(layoutTimeline(dates, axisOf('2022-01-01', '2024-09-09')).tight).toBe(true);
    expect(layoutTimeline(dates, axisOf('2022-01-01', '2024-08-26')).tight).toBe(false);
  });

  it("says how many sessions are under each flag's pole", () => {
    const { flags } = layoutTimeline(['2022-02-05', '2022-02-12', '2023-05-20', '2024-06-08'], AXIS);
    expect(flags.map((flag) => flag.under)).toEqual([2, 1]);
    // Every session in one month: both flags stand on the same stack.
    const oneMonth = layoutTimeline(['2023-05-06', '2023-05-13', '2023-05-20'], AXIS);
    expect(oneMonth.flags.map((flag) => [flag.date, flag.x, flag.side, flag.row, flag.under])).toEqual([
      ['2023-05-06', 0.499, 'left', 0, 3],
      ['2023-05-20', 0.499, 'right', 0, 3],
    ]);
    expect(oneMonth.tight).toBe(false);
  });
});

describe('nearestDot', () => {
  const dots = [
    { x: 0.1, level: 0 },
    { x: 0.1, level: 1 },
    { x: 0.1, level: 2 },
    { x: 0.5, level: 0 },
    { x: 0.9, level: 0 },
  ];

  it('takes the nearest along the axis', () => {
    expect(nearestDot(dots, 0.45, 0)).toBe(3);
    expect(nearestDot(dots, 0.75, 0)).toBe(4);
    expect(nearestDot(dots, 2, 0)).toBe(4);
    // Whatever the height: a dot of another month is never nearer than the month under the pointer.
    expect(nearestDot(dots, 0.45, 2)).toBe(3);
  });

  it("takes the nearest level within a month's stack", () => {
    expect(nearestDot(dots, 0.12, 0)).toBe(0);
    expect(nearestDot(dots, 0.12, 1)).toBe(1);
    expect(nearestDot(dots, 0.12, 9)).toBe(2);
    expect(nearestDot(dots, -1, -3)).toBe(0);
  });

  it('takes the earlier month, and the lower dot, of two equally near', () => {
    const even = [
      { x: 0.25, level: 0 },
      { x: 0.25, level: 1 },
      { x: 0.75, level: 0 },
    ];
    expect(nearestDot(even, 0.5, 0)).toBe(0);
    expect(nearestDot(even, 0.25, 0.5)).toBe(0);
  });

  it('is -1 without dots', () => {
    expect(nearestDot([], 0.5, 0)).toBe(-1);
  });
});
