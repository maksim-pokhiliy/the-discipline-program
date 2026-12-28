import * as Sentry from "@sentry/nextjs";

const isProduction = process.env.NODE_ENV === "production";

const MONOBANK_API_PATH = "/api/merchant/";
const BILLING_WEBHOOK_PATH = "/api/billing/monobank/";
const REQUEST_HEADER_ATTRIBUTE = "http.request.header.";
const QUERY_OF_ADDRESS = /\?.*$/;
const ADDRESS_OUTSIDE_MONOBANK_API = new RegExp(`^(?!.*${MONOBANK_API_PATH})`);

const dropMonobankBreadcrumb = (breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb | null => {
  const url: unknown = breadcrumb.data?.url;

  return typeof url === "string" && url.includes(MONOBANK_API_PATH) ? null : breadcrumb;
};

const isBillingWebhookEvent = ({ request, transaction }: Sentry.Event): boolean =>
  [request?.url, transaction].some((address) => address?.includes(BILLING_WEBHOOK_PATH));

const withoutRequestHeaders = <Value>(attributes: Record<string, Value>): Record<string, Value> =>
  Object.fromEntries(
    Object.entries(attributes).filter(([name]) => !name.startsWith(REQUEST_HEADER_ATTRIBUTE)),
  );

const dropBillingWebhookRequest = <Event extends Sentry.Event>(event: Event): Event => {
  if (!isBillingWebhookEvent(event)) {
    return event;
  }

  delete event.request?.data;
  delete event.request?.cookies;
  delete event.request?.headers;
  delete event.request?.query_string;

  if (event.request?.url !== undefined) {
    event.request.url = event.request.url.replace(QUERY_OF_ADDRESS, "");
  }

  const trace = event.contexts?.trace;

  if (trace?.data !== undefined) {
    trace.data = withoutRequestHeaders(trace.data);
  }

  return event;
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
    beforeSend: dropBillingWebhookRequest,
    beforeSendTransaction: dropBillingWebhookRequest,
  });
};
