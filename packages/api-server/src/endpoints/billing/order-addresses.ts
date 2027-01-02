import { PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";
import { letterLanguageOf } from "@repo/email";
import { baseEnv } from "@repo/env/base";

import { kyivDateOf } from "./kyiv-calendar";
import { platformUrl } from "./purchase-invoice";

export const PURCHASE_RETURN_PATH = "/purchase";

const ATHLETE_HOME_PATH = "/athlete";
const ISO_DATE_LENGTH = 10;

export type CheckoutRefusal =
  | "ALREADY_YOURS"
  | "PAYMENT_PROCESSING"
  | "NOT_FOR_SALE"
  | "PAYMENTS_DOWN"
  | "LINK_UNKNOWN";

export const returnUrlOf = (secret: string): string => {
  const url = new URL(PURCHASE_RETURN_PATH, baseEnv.NEXT_PUBLIC_MARKETING_URL);

  url.searchParams.set("secret", secret);

  return url.toString();
};

export const signInUrlOf = (orderId: string, locale: string): string =>
  platformUrl(`/athlete/checkout/${orderId}`, letterLanguageOf(locale));

export const athleteHomeUrl = (): string => platformUrl(ATHLETE_HOME_PATH);

const siteDialogUrl = (params: Record<string, string>): string => {
  const url = new URL(PAGE_SLUG_PATH_MAP[PageSlug.STOREFRONT], baseEnv.NEXT_PUBLIC_MARKETING_URL);

  url.search = new URLSearchParams(params).toString();

  return url.toString();
};

export const programsUrlOf = (language: string): string => siteDialogUrl({ lang: language });

export const unknownLinkUrl = (): string =>
  siteDialogUrl({ purchase: "LINK_UNKNOWN" satisfies CheckoutRefusal });

type RefusedOrder = { autoRenew: boolean; locale: string; product: { slug: string } };

export const refusalUrlOf = (
  { autoRenew, locale, product }: RefusedOrder,
  purchase: Exclude<CheckoutRefusal, "LINK_UNKNOWN">,
  until: Date | null = null,
): string =>
  siteDialogUrl({
    program: product.slug,
    purchase,
    renew: autoRenew ? "1" : "0",
    lang: locale,
    ...(until === null ? {} : { until: kyivDateOf(until).toISOString().slice(0, ISO_DATE_LENGTH) }),
  });
