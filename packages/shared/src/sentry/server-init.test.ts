import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

import * as Sentry from "@sentry/nextjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { initSentryServer } from "./server-init";

const LOOPBACK = "127.0.0.1";
const WALLET_CARD_PATH = "/api/merchant/wallet/card";
const INVOICE_CREATE_PATH = "/api/merchant/invoice/create";
const CONTROL_PATH = "/api/control/orders";
const FLUSH_TIMEOUT_MS = 5_000;

type Received = {
  method: string | undefined;
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
};

const cardToken = ["card", crypto.randomUUID(), "a+b/c="].join("-");
const received: Received[] = [];

let server: Server;

const startServer = async (): Promise<string> => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks);
      const body = request.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw;
      const { pathname } = new URL(request.url ?? "/", `http://${LOOPBACK}`);

      received.push({
        method: request.method,
        path: pathname,
        headers: request.headers,
        body: body.toString("utf8"),
      });
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{}");
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, LOOPBACK, resolve);
  });

  const { port } = server.address() as AddressInfo;

  return `${LOOPBACK}:${port}`;
};

const requestTo = (path: string): Received => {
  const request = received.find((candidate) => candidate.path === path);

  if (request === undefined) {
    throw new Error(`no request reached ${path}`);
  }

  return request;
};

const readEnvelopes = (): string =>
  received
    .filter(({ path }) => path.endsWith("/envelope/"))
    .map(({ body }) => body)
    .join("\n");

const formsOf = (value: string): string[] => [
  value,
  encodeURIComponent(value),
  new URLSearchParams([["", value]]).toString().slice(1),
];

beforeAll(async () => {
  const host = await startServer();
  const origin = `http://${host}`;

  for (const name of ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"]) {
    vi.stubEnv(name, undefined);
  }

  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", `http://publickey@${host}/1`);
  initSentryServer();

  await Sentry.startSpan({ name: "purchase", op: "test" }, async () => {
    await fetch(`${origin}${WALLET_CARD_PATH}?${new URLSearchParams({ cardToken })}`, {
      method: "DELETE",
    });
    await fetch(`${origin}${INVOICE_CREATE_PATH}`, { method: "POST", body: "{}" });
    await fetch(`${origin}${CONTROL_PATH}`);
    Sentry.captureException(new Error("synthetic failure after the calls"));
  });
  await Sentry.flush(FLUSH_TIMEOUT_MS);
});

afterAll(async () => {
  await Sentry.close(FLUSH_TIMEOUT_MS);
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe("initSentryServer and the calls to Monobank", () => {
  it("records a card token in no envelope, neither raw nor encoded", () => {
    const envelopes = readEnvelopes();

    expect(envelopes).toContain("synthetic failure after the calls");
    expect(formsOf(cardToken).filter((form) => envelopes.includes(form))).toEqual([]);
  });

  it.each([
    ["the removal of a card", WALLET_CARD_PATH],
    ["a new invoice", INVOICE_CREATE_PATH],
  ])("sends no trace header with %s", (_name, path) => {
    const { headers } = requestTo(path);

    expect(headers).not.toHaveProperty("sentry-trace");
    expect(headers).not.toHaveProperty("baggage");
  });
});

describe("initSentryServer and every other call", () => {
  it("sends both trace headers", () => {
    const { headers } = requestTo(CONTROL_PATH);

    expect(headers).toHaveProperty("sentry-trace");
    expect(headers).toHaveProperty("baggage");
  });

  it("records a breadcrumb and a span", () => {
    const items = readEnvelopes()
      .split("\n")
      .filter((line) => line.includes(CONTROL_PATH));

    expect(items.filter((line) => line.includes('"breadcrumbs"'))).not.toEqual([]);
    expect(items.filter((line) => line.includes('"spans"'))).not.toEqual([]);
  });
});
