// The layout of the dot timeline on a game's page: one dot per session on the record's time axis.
// Every session sits at the middle of its month, the sessions of one month stack, the axis is cut
// into a column per calendar year, and the first and the last session carry a date flag.
// Pure: no DOM (gamesessions.ts draws it).

import { dayNumber } from './format.ts';
import { SLIVER } from './scale.ts';
import type { StripScale } from './scale.ts';

/** A game played more than once gets room for this many stacked dots, so most timelines are one height. */
const MIN_STACK = 4;
/** A first flag left of this share of the axis opens to the right of its pole. */
const FLAG_OPENS_RIGHT = 0.26;
/** A last flag right of this share opens to the left of its pole. */
const FLAG_OPENS_LEFT = 0.74;
/** Two flags that open the same way and are closer than this would run into each other: they take two lines. */
const FLAGS_TIGHT = 0.28;
/** A narrow card has room for this many year labels side by side. */
const YEAR_LABELS = 8;
/** How far past either end of the axis a month may sit. Over a record of four years or more, half a month is less. */
const OVERHANG = 0.01;
/** The mean length of a month. */
const DAYS_PER_MONTH = 30.4375;

export interface TimelineYear {
  year: number;
  /** Its share of the axis, 0 to 1. */
  grow: number;
  /** The game's sessions that year. */
  count: number;
  /** The first or the last year, with under SLIVER of the axis: it has only just begun (or the record began in December). */
  sliver: boolean;
  /** Keeps its label on a narrow card, where a long record has more years than there is room for. */
  labelled: boolean;
}

export interface TimelineDot {
  /**
   * Where its month sits along the axis (the 15th of the month), 0 to 1. A little outside that when
   * the axis begins after the 15th or ends before it: moved in, it would lie on the month beside it.
   */
  x: number;
  /** How many of the game's sessions that month came before it: 0 is the lowest dot. */
  level: number;
}

export interface TimelineFlag {
  date: string;
  x: number;
  /** Which way the label opens from its pole. */
  side: 'left' | 'right' | 'centre';
  /** 1 when it sits on the second line (two flags that would run into each other). */
  row: 0 | 1;
  /** Sessions in that month: the pole stops above them. */
  under: number;
}

export interface Timeline {
  years: TimelineYear[];
  dots: TimelineDot[];
  flags: TimelineFlag[];
  /** Dots the plot is tall enough for. */
  stack: number;
  /** Two lines of flags. */
  tight: boolean;
  /** One month's share of the axis, in percent: the dot's size follows it. */
  month: number;
}

function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** Lays a game's sessions out on the site's time axis. `dates` are oldest first; dot i belongs to date i. */
export function layoutTimeline(dates: readonly string[], axis: StripScale): Timeline {
  const days = axis.end - axis.start;
  // Not axis.at, which stops at both ends.
  const placeOf = (month: string): number => Math.min(1 + OVERHANG, Math.max(-OVERHANG, (dayNumber(`${month}-15`) - axis.start) / days));
  const perMonth = new Map<string, number>();
  const dots: TimelineDot[] = dates.map((date) => {
    const month = monthOf(date);
    const level = perMonth.get(month) ?? 0;
    perMonth.set(month, level + 1);
    return { x: placeOf(month), level };
  });
  const inMonthOf = (date: string): number => perMonth.get(monthOf(date)) ?? 0;

  const flags: TimelineFlag[] = [];
  let tight = false;
  const first = dots[0];
  const last = dots.at(-1);
  const firstDate = dates[0];
  const lastDate = dates.at(-1);
  if (first && last && firstDate !== undefined && lastDate !== undefined) {
    const once = dots.length === 1;
    const firstSide = first.x < FLAG_OPENS_RIGHT ? 'right' : once && first.x <= FLAG_OPENS_LEFT ? 'centre' : 'left';
    if (once) {
      flags.push({ date: firstDate, x: first.x, side: firstSide, row: 0, under: inMonthOf(firstDate) });
    } else {
      const lastSide = last.x > FLAG_OPENS_LEFT ? 'left' : 'right';
      tight = firstSide === lastSide && last.x - first.x < FLAGS_TIGHT;
      // The upper label then passes over the other flag's pole without crossing its label.
      flags.push({ date: firstDate, x: first.x, side: firstSide, row: tight && firstSide === 'left' ? 1 : 0, under: inMonthOf(firstDate) });
      flags.push({ date: lastDate, x: last.x, side: lastSide, row: tight && lastSide === 'right' ? 1 : 0, under: inMonthOf(lastDate) });
    }
  }

  const spans = axis.bands.map((band, index) => {
    const grow = Math.max(0, Math.min(1, band.to) - Math.max(0, band.from));
    return { year: band.year, grow, sliver: grow < SLIVER && (index === 0 || index === axis.bands.length - 1) };
  });
  // Every step-th year is labelled, counted back from the newest that is not a sliver.
  const whole = spans.filter((span) => !span.sliver).map((span) => span.year);
  const step = Math.max(1, Math.ceil(whole.length / YEAR_LABELS));
  const years: TimelineYear[] = spans.map((span) => {
    const prefix = `${String(span.year).padStart(4, '0')}-`;
    const place = whole.indexOf(span.year);
    return { ...span, count: dates.filter((date) => date.startsWith(prefix)).length, labelled: place >= 0 && (whole.length - 1 - place) % step === 0 };
  });

  return {
    years,
    dots,
    flags,
    stack: dots.length <= 1 ? 1 : Math.max(MIN_STACK, ...perMonth.values()),
    tight,
    // The share follows the axis's length, so a dot stays a little narrower than a month as the record grows.
    month: days > 0 ? (DAYS_PER_MONTH / days) * 100 : 0,
  };
}

/** The dot nearest to a point of the plot: the closest along the axis, then by level. -1 without dots. */
export function nearestDot(dots: readonly TimelineDot[], x: number, level: number): number {
  let column: number | undefined;
  let reach = Number.POSITIVE_INFINITY;
  for (const dot of dots) {
    const away = Math.abs(dot.x - x);
    if (away < reach) {
      reach = away;
      column = dot.x;
    }
  }
  // A month's stack shares one x: the pointer's height picks the dot within it.
  let best = -1;
  let gap = Number.POSITIVE_INFINITY;
  dots.forEach((dot, index) => {
    if (dot.x !== column) return;
    const away = Math.abs(dot.level - level);
    if (away < gap) {
      gap = away;
      best = index;
    }
  });
  return best;
}
