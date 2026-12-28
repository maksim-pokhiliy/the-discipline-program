import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type Period, PeriodUnit } from "@repo/contracts/common";

import { addPeriodInKyiv, kyivDateOf } from "./kyiv-calendar";

const MS_PER_HOUR = 3_600_000;
const HOURS_PER_DAY = 24;
const WINTER_INSTANT = new Date("2027-01-15T12:00:00.000Z");

const PROCESS_ZONES: [zone: string, winterOffsetMinutes: number][] = [
  ["UTC", 0],
  ["America/New_York", 300],
  ["Europe/Kyiv", -120],
];

const period = (periodCount: number, periodUnit: PeriodUnit): Period => ({
  periodCount,
  periodUnit,
});

const DAY = period(1, PeriodUnit.DAY);
const WEEK = period(1, PeriodUnit.WEEK);
const FOUR_WEEKS = period(4, PeriodUnit.WEEK);
const MONTH = period(1, PeriodUnit.MONTH);
const YEAR = period(1, PeriodUnit.YEAR);

const endOf = (start: string, added: Period): string =>
  addPeriodInKyiv(new Date(start), added).toISOString();

const endsInARow = (start: string, added: Period, times: number): string[] => {
  const ends: string[] = [];
  let current = start;

  for (let turn = 0; turn < times; turn++) {
    current = endOf(current, added);
    ends.push(current);
  }

  return ends;
};

const hoursOf = (start: string, added: Period): number =>
  (new Date(endOf(start, added)).getTime() - new Date(start).getTime()) / MS_PER_HOUR;

const hourlyInstants = (from: string, days: number): Date[] =>
  Array.from(
    { length: days * HOURS_PER_DAY },
    (_, hour) => new Date(new Date(from).getTime() + hour * MS_PER_HOUR),
  );

const PERIODS_FROM_MIDDAY: [name: string, added: Period, end: string][] = [
  ["1 day", DAY, "2027-06-16T09:00:00.000Z"],
  ["1 week", WEEK, "2027-06-22T09:00:00.000Z"],
  ["4 weeks", FOUR_WEEKS, "2027-07-13T09:00:00.000Z"],
  ["1 month", MONTH, "2027-07-15T09:00:00.000Z"],
  ["12 months", period(12, PeriodUnit.MONTH), "2028-06-15T09:00:00.000Z"],
  ["1 year", YEAR, "2028-06-15T09:00:00.000Z"],
];

const MONTH_ENDS: [name: string, start: string, added: Period, end: string][] = [
  [
    "29 February and a year is 28 February",
    "2028-02-29T10:00:00.000Z",
    YEAR,
    "2029-02-28T10:00:00.000Z",
  ],
  [
    "31 December and two months is 29 February of a leap year",
    "2027-12-31T10:00:00.000Z",
    period(2, PeriodUnit.MONTH),
    "2028-02-29T10:00:00.000Z",
  ],
];

const CLOCK_CHANGES: [name: string, start: string, added: Period, end: string][] = [
  [
    "03:30 and 4 weeks to the day that has no 03:30 is 04:30",
    "2027-02-28T01:30:00.000Z",
    FOUR_WEEKS,
    "2027-03-28T01:30:00.000Z",
  ],
  [
    "03:30 and 4 weeks to the day that has two of them is the first",
    "2027-10-03T00:30:00.000Z",
    FOUR_WEEKS,
    "2027-10-31T00:30:00.000Z",
  ],
  [
    "the second 03:30 and a day is 03:30",
    "2027-10-31T01:30:00.000Z",
    DAY,
    "2027-11-01T01:30:00.000Z",
  ],
];

describe.each(PROCESS_ZONES)("Kyiv's calendar in a process at %s", (zone, winterOffset) => {
  beforeEach(() => {
    vi.stubEnv("TZ", zone);
    expect(WINTER_INSTANT.getTimezoneOffset()).toBe(winterOffset);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("moves a month at a time from 31 January to the 28th and stays on it", () => {
    expect(endsInARow("2027-01-31T08:00:00.000Z", MONTH, 5)).toEqual([
      "2027-02-28T08:00:00.000Z",
      "2027-03-28T07:00:00.000Z",
      "2027-04-28T07:00:00.000Z",
      "2027-05-28T07:00:00.000Z",
      "2027-06-28T07:00:00.000Z",
    ]);
  });

  it.each(MONTH_ENDS)("%s", (_name, start, added, end) => {
    expect(endOf(start, added)).toBe(end);
  });

  it.each([
    ["spring", "2027-03-10T10:00:00.000Z", 671, "2027-04-07T09:00:00.000Z"],
    ["autumn", "2027-10-15T09:00:00.000Z", 673, "2027-11-12T10:00:00.000Z"],
  ])("keeps the local time of 4 weeks across the %s change", (_season, start, hours, end) => {
    expect(endOf(start, FOUR_WEEKS)).toBe(end);
    expect(hoursOf(start, FOUR_WEEKS)).toBe(hours);
  });

  it.each(CLOCK_CHANGES)("%s", (_name, start, added, end) => {
    expect(endOf(start, added)).toBe(end);
  });

  it.each(PERIODS_FROM_MIDDAY)("adds %s", (_name, added, end) => {
    expect(endOf("2027-06-15T09:00:00.000Z", added)).toBe(end);
  });

  it("keeps the minutes, the seconds and the milliseconds", () => {
    expect(endOf("2027-01-31T08:17:43.219Z", MONTH)).toBe("2027-02-28T08:17:43.219Z");
  });

  it.each([
    ["the evening of 31 January in UTC is 1 February", "2027-01-31T22:30:00.000Z", "2027-02-01"],
    ["the last minute of 31 July", "2027-07-31T20:59:00.000Z", "2027-07-31"],
    ["the first minute of 1 August", "2027-07-31T21:00:00.000Z", "2027-08-01"],
  ])("dates an instant at UTC midnight of its Kyiv day: %s", (_name, instant, date) => {
    expect(kyivDateOf(new Date(instant)).toISOString()).toBe(`${date}T00:00:00.000Z`);
  });
});

describe("a period in Kyiv's calendar", () => {
  it.each([
    ["spring", "2027-03-25T00:00:00.000Z"],
    ["autumn", "2027-10-28T00:00:00.000Z"],
  ])("ends after its start at every hour around the %s change", (_season, from) => {
    const notForward = hourlyInstants(from, 6).filter(
      (start) => addPeriodInKyiv(start, DAY) <= start,
    );

    expect(notForward).toEqual([]);
  });

  it.each([
    ["a leap day", "2028-02-29T10:00:00.000Z"],
    ["a day in summer", "2027-06-15T09:00:00.000Z"],
  ])("is the same for 12 months and for a year from %s", (_name, start) => {
    expect(endOf(start, period(12, PeriodUnit.MONTH))).toBe(endOf(start, YEAR));
  });

  it.each([
    ["spring", "2027-03-25T10:00:00.000Z"],
    ["autumn", "2027-10-28T09:00:00.000Z"],
  ])("is the same for 7 days and for a week across the %s change", (_season, start) => {
    expect(endOf(start, period(7, PeriodUnit.DAY))).toBe(endOf(start, WEEK));
  });
});
