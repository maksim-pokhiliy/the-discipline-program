export const PROFILE_URL = "https://platform.example.test/athlete/profile";
export const PROGRAMS_URL = "https://site.example.test/storefront";
export const LINK_URL = "https://platform.example.test/invite/synthetic-link-of-the-letter";
export const RESET_URL = "https://platform.example.test/reset-password/synthetic-link";
export const TITLE = "База сили";

export const ENDS_AT = new Date("2027-01-29T12:05:00.000Z");
export const CHARGED_AT = new Date("2027-01-30T12:05:00.000Z");
export const GRACE_ENDS_AT = new Date("2027-01-31T12:05:00.000Z");

export const LINK = {
  url: LINK_URL,
  expiresInHours: 72,
  expiresAt: new Date("2027-07-01T09:30:00.000Z"),
};

export const PAID = {
  productTitle: TITLE,
  amountCents: 100_000,
  currency: "UAH",
  accessEndsAt: ENDS_AT,
  nextChargeAt: null,
  isCanceled: false,
};
export const NEWCOMER = { ...PAID, isInGrace: false, isAccessOver: false };
export const FAILED = {
  productTitle: TITLE,
  graceEndsAt: GRACE_ENDS_AT,
  repeatAt: CHARGED_AT,
};
export const LAST_DAY = { productTitle: TITLE, graceEndsAt: GRACE_ENDS_AT };
export const ENDING = { productTitle: TITLE, accessEndsAt: ENDS_AT };
export const PROGRAM_CLOSED = { ...ENDING, isInGrace: false, isAccessOver: false };
