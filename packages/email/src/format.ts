import { fillWords } from "@repo/shared";

import { type LetterSet } from "./words/en";

const TIME_ZONE = "Europe/Kyiv";
const CENTS_PER_UNIT = 100;
const FRACTION_DIGITS = 2;
const PARTS_OF_A_DAY: readonly Intl.DateTimeFormatPartTypes[] = ["day", "month", "year"];

const currencySymbolOf = (currency: string, tag: string): string =>
  new Intl.NumberFormat(tag, { style: "currency", currency, currencyDisplay: "narrowSymbol" })
    .formatToParts(0)
    .find(({ type }) => type === "currency")?.value ?? currency;

export const formatAmount = (
  amountCents: number,
  currency: string,
  { format }: LetterSet,
): string => {
  const digits = amountCents % CENTS_PER_UNIT === 0 ? 0 : FRACTION_DIGITS;
  const value = new Intl.NumberFormat(format.tag, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountCents / CENTS_PER_UNIT);

  return fillWords(format.amount, {
    value,
    code: currency,
    symbol: currencySymbolOf(currency, format.tag),
  });
};

export const formatKyivDay = (instant: Date, { format }: LetterSet): string => {
  const parts = new Intl.DateTimeFormat(format.tag, {
    timeZone: TIME_ZONE,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).formatToParts(instant);
  const lastPart = parts.map(({ type }) => PARTS_OF_A_DAY.includes(type)).lastIndexOf(true);

  return parts
    .slice(0, lastPart + 1)
    .map(({ value }) => value)
    .join("");
};

export const formatKyivMoment = (instant: Date, set: LetterSet): string => {
  const time = new Intl.DateTimeFormat(set.format.tag, {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(instant);

  return fillWords(set.texts.layout.moment, { date: formatKyivDay(instant, set), time });
};

export const paragraphOf = (...sentences: string[]): string => sentences.join(" ");
