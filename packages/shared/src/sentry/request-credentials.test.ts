import { describe, expect, it } from "vitest";

import { withoutRequestCredentials } from "./request-credentials";

const HEADERS_WITH_CREDENTIALS = [
  "cookie",
  "Cookie",
  "authorization",
  "Authorization",
  "proxy-authorization",
  "forwarded",
  "x-client-secret",
  "x-session-id",
  "x-user-password",
  "x-csrf-token",
  "x-vercel-oidc-token",
  "x-vercel-protection-bypass",
  "x-vercel-proxy-signature",
  "x-vercel-sc-headers",
];

const HEADERS_WITHOUT_CREDENTIALS = [
  "content-type",
  "host",
  "idempotency-key",
  "referer",
  "user-agent",
  "x-forwarded-host",
  "x-request-id",
];

const attributeOf = (header: string): string =>
  `http.request.header.${header.toLowerCase().replaceAll("-", "_")}`;

const cleaned = (header: string) =>
  withoutRequestCredentials({
    request: { method: "GET", headers: { [header]: "synthetic" } },
    contexts: {
      trace: {
        trace_id: "trace",
        span_id: "span",
        data: { [attributeOf(header)]: "synthetic", "sentry.op": "http.server" },
      },
    },
  });

describe("the credentials of a request in an event for Sentry", () => {
  it.each(HEADERS_WITH_CREDENTIALS)("lose the header %s and its trace attribute", (header) => {
    const event = cleaned(header);

    expect(event.request).toEqual({ method: "GET", headers: {} });
    expect(event.contexts?.trace?.data).toEqual({ "sentry.op": "http.server" });
  });

  it("lose every parsed cookie", () => {
    const event = withoutRequestCredentials({ request: { cookies: { visit: "synthetic" } } });

    expect(event.request).toEqual({});
  });

  it("lose the trace attribute of a single cookie", () => {
    const event = withoutRequestCredentials({
      contexts: {
        trace: {
          trace_id: "trace",
          span_id: "span",
          data: { [`${attributeOf("cookie")}.visit`]: "synthetic" },
        },
      },
    });

    expect(event.contexts?.trace?.data).toEqual({});
  });

  it.each(HEADERS_WITHOUT_CREDENTIALS)("are not looked for in the header %s", (header) => {
    const event = cleaned(header);

    expect(event.request?.headers).toEqual({ [header]: "synthetic" });
    expect(event.contexts?.trace?.data).toHaveProperty([attributeOf(header)], "synthetic");
  });

  it("are not looked for in a trace attribute that is no request header", () => {
    const data = { "next.session_kind": "synthetic" };
    const event = withoutRequestCredentials({
      contexts: { trace: { trace_id: "trace", span_id: "span", data } },
    });

    expect(event.contexts?.trace?.data).toEqual({ "next.session_kind": "synthetic" });
  });

  it("are absent from an event without a request", () => {
    expect(withoutRequestCredentials({ message: "synthetic" })).toEqual({ message: "synthetic" });
  });
});
