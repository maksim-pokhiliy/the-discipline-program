import * as Sentry from "@sentry/nextjs";

const isProduction = process.env.NODE_ENV === "production";

const MONOBANK_API_PATH = "/api/merchant/";
const ADDRESS_OUTSIDE_MONOBANK_API = new RegExp(`^(?!.*${MONOBANK_API_PATH})`);

const dropMonobankBreadcrumb = (breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb | null => {
  const url: unknown = breadcrumb.data?.url;

  return typeof url === "string" && url.includes(MONOBANK_API_PATH) ? null : breadcrumb;
};

export const initSentryServer = (): void => {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

  if (!dsn) {
    return;
  }

  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    tracesSampleRate: isProduction ? 0.1 : 1.0,
    debug: false,
    tracePropagationTargets: [ADDRESS_OUTSIDE_MONOBANK_API],
    ignoreSpans: [MONOBANK_API_PATH],
    beforeBreadcrumb: dropMonobankBreadcrumb,
  });
};
