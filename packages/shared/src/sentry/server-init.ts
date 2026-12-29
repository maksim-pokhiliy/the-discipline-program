import * as Sentry from "@sentry/nextjs";

import { withoutAddressSecrets } from "./address-secrets";
import { withoutHeaderAttributes, withoutRequestCredentials } from "./request-credentials";

const isProduction = process.env.NODE_ENV === "production";

const MONOBANK_API_PATH = "/api/merchant/";
const PATHS_WITHOUT_REQUEST_DATA = ["/api/billing/monobank/", "/api/cron/"];
const QUERY_OF_ADDRESS = /\?.*$/;
const ADDRESS_OUTSIDE_MONOBANK_API = new RegExp(`^(?!.*${MONOBANK_API_PATH})`);

const dropMonobankBreadcrumb = (breadcrumb: Sentry.Breadcrumb): Sentry.Breadcrumb | null => {
  const url: unknown = breadcrumb.data?.url;

  return typeof url === "string" && url.includes(MONOBANK_API_PATH) ? null : breadcrumb;
};

const isWithoutRequestData = ({ request, transaction }: Sentry.Event): boolean =>
  PATHS_WITHOUT_REQUEST_DATA.some((path) =>
    [request?.url, transaction].some((address) => address?.includes(path)),
  );

const dropPrivateRequest = <Event extends Sentry.Event>(event: Event): Event => {
  if (!isWithoutRequestData(event)) {
    return event;
  }

  delete event.request?.headers;
  delete event.request?.query_string;

  if (event.request?.url !== undefined) {
    event.request.url = event.request.url.replace(QUERY_OF_ADDRESS, "");
  }

  const trace = event.contexts?.trace;

  if (trace?.data !== undefined) {
    trace.data = withoutHeaderAttributes(trace.data);
  }

  return event;
};

const cleanRequest = <Event extends Sentry.Event>(event: Event): Event => {
  delete event.request?.data;

  return withoutAddressSecrets(dropPrivateRequest(withoutRequestCredentials(event)));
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
    beforeSend: cleanRequest,
    beforeSendTransaction: cleanRequest,
  });
};
