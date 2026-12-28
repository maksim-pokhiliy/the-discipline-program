import { type Period, PeriodUnit } from "@repo/contracts/common";

import { DAYS_IN_WEEK, MS_PER_DAY } from "../../utils/date-helpers";

const KYIV_TIME_ZONE = "Europe/Kyiv";
const MONTHS_IN_YEAR = 12;

const kyivClock = new Intl.DateTimeFormat("en-US", {
  timeZone: KYIV_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

const wallTimeOf = (instant: Date): Date => {
  const parts = new Map(kyivClock.formatToParts(instant).map(({ type, value }) => [type, value]));
  const read = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.get(type));

  return new Date(
    Date.UTC(
      read("year"),
      read("month") - 1,
      read("day"),
      read("hour"),
      read("minute"),
      read("second"),
      instant.getUTCMilliseconds(),
    ),
  );
};

const offsetAt = (instant: Date): number => wallTimeOf(instant).getTime() - instant.getTime();

const instantOf = (wallTime: Date): Date => {
  const wallMs = wallTime.getTime();
  const byOffsetBefore = new Date(wallMs - offsetAt(new Date(wallMs - MS_PER_DAY)));
  const byOffsetAfter = new Date(wallMs - offsetAt(new Date(wallMs + MS_PER_DAY)));
  const isOnlyAfter =
    wallTimeOf(byOffsetBefore).getTime() !== wallMs &&
    wallTimeOf(byOffsetAfter).getTime() === wallMs;

  return isOnlyAfter ? byOffsetAfter : byOffsetBefore;
};

const addDays = (wallTime: Date, days: number): Date =>
  new Date(wallTime.getTime() + days * MS_PER_DAY);

const addMonths = (wallTime: Date, months: number): Date => {
  const year = wallTime.getUTCFullYear();
  const month = wallTime.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const moved = new Date(wallTime);

  moved.setUTCFullYear(year, month, Math.min(wallTime.getUTCDate(), lastDay));

  return moved;
};

const addPeriod = (wallTime: Date, { periodCount, periodUnit }: Period): Date => {
  switch (periodUnit) {
    case PeriodUnit.DAY:
      return addDays(wallTime, periodCount);
    case PeriodUnit.WEEK:
      return addDays(wallTime, periodCount * DAYS_IN_WEEK);
    case PeriodUnit.MONTH:
      return addMonths(wallTime, periodCount);
    case PeriodUnit.YEAR:
      return addMonths(wallTime, periodCount * MONTHS_IN_YEAR);
  }
};

export const addPeriodInKyiv = (start: Date, period: Period): Date =>
  instantOf(addPeriod(wallTimeOf(start), period));

export const kyivDateOf = (instant: Date): Date => {
  const wallTime = wallTimeOf(instant);

  return new Date(
    Date.UTC(wallTime.getUTCFullYear(), wallTime.getUTCMonth(), wallTime.getUTCDate()),
  );
};
