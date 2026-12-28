import type { Event } from "@sentry/nextjs";

const REQUEST_HEADER_ATTRIBUTE = "http.request.header.";
const CREDENTIAL_NAME =
  /auth|bypass|cookie|password|secret|session|signature|token|sc[-_]headers|^forwarded$/i;

const withoutNames = <Value>(
  values: Record<string, Value>,
  isRemoved: (name: string) => boolean,
): Record<string, Value> =>
  Object.fromEntries(Object.entries(values).filter(([name]) => !isRemoved(name)));

const isCredential = (name: string): boolean => CREDENTIAL_NAME.test(name);

const isHeaderAttribute = (name: string): boolean => name.startsWith(REQUEST_HEADER_ATTRIBUTE);

export const withoutHeaderAttributes = <Value>(
  attributes: Record<string, Value>,
): Record<string, Value> => withoutNames(attributes, isHeaderAttribute);

export const withoutRequestCredentials = <SentryEvent extends Event>(
  event: SentryEvent,
): SentryEvent => {
  delete event.request?.cookies;

  if (event.request?.headers !== undefined) {
    event.request.headers = withoutNames(event.request.headers, isCredential);
  }

  const trace = event.contexts?.trace;

  if (trace?.data !== undefined) {
    trace.data = withoutNames(
      trace.data,
      (name) =>
        isHeaderAttribute(name) && isCredential(name.slice(REQUEST_HEADER_ATTRIBUTE.length)),
    );
  }

  return event;
};
