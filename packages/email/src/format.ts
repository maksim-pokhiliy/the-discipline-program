const DATE_LOCALE = "en-GB";
const AMOUNT_LOCALE = "en-US";
const TIME_ZONE = "Europe/Kyiv";
const TIME_ZONE_NAME = "Kyiv time";
const CENTS_PER_UNIT = 100;
const FRACTION_DIGITS = 2;

const dateFormat = new Intl.DateTimeFormat(DATE_LOCALE, {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "long",
  year: "numeric",
});

const timeFormat = new Intl.DateTimeFormat(DATE_LOCALE, {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const formatAmount = (amountCents: number, currency: string): string => {
  const digits = amountCents % CENTS_PER_UNIT === 0 ? 0 : FRACTION_DIGITS;
  const amount = new Intl.NumberFormat(AMOUNT_LOCALE, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amountCents / CENTS_PER_UNIT);

  return `${amount} ${currency}`;
};

export const formatKyivDate = (instant: Date): string => dateFormat.format(instant);

export const formatKyivHour = (instant: Date): string =>
  `${formatKyivDate(instant)}, ${timeFormat.format(instant)} ${TIME_ZONE_NAME}`;
