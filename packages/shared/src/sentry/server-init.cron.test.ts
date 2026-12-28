import { createServer, type IncomingMessage, type Server } from "node:http";
import { gunzipSync } from "node:zlib";

import * as Sentry from "@sentry/nextjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { initSentryServer } from "./server-init";

const LOOPBACK = "127.0.0.1";
const CRON_PATHS = ["/api/cron/billing", "/api/cron/retention"];
const CONTROL_PATH = "/api/control/orders";
const HEADER_ATTRIBUTE_PREFIX = "http.request.header.";
const FLUSH_TIMEOUT_MS = 5_000;

type Marks = { secret: string; header: string; cookie: string; query: string; body: string };

type SentryEvent = {
  type?: string;
  transaction?: string;
  exception?: { values: { value: string }[] };
  request?: Record<string, unknown>;
  contexts?: { trace?: { data?: Record<string, unknown> } };
};

const createMarks = (): Marks => ({
  secret: `secret-${crypto.randomUUID()}`,
  header: `header-${crypto.randomUUID()}`,
  cookie: `cookie-${crypto.randomUUID()}`,
  query: `query-${crypto.randomUUID()}`,
  body: `body-${crypto.randomUUID()}`,
});

const marksByPath = new Map([...CRON_PATHS, CONTROL_PATH].map((path) => [path, createMarks()]));
const envelopes: string[] = [];
const servers: Server[] = [];

const marksOf = (path: string): Marks => {
  const marks = marksByPath.get(path);

  if (marks === undefined) {
    throw new Error(`no request goes to ${path}`);
  }

  return marks;
};

const readBody = async (request: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = [];

  await new Promise((resolve, reject) => {
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", resolve);
    request.on("error", reject);
  });

  return Buffer.concat(chunks);
};

const listen = async (server: Server): Promise<string> => {
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, LOOPBACK, resolve);
  });

  const address = server.address();

  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }

  return `${LOOPBACK}:${address.port}`;
};

const createSink = (): Server =>
  createServer((request, response) => {
    void readBody(request).then((raw) => {
      const isZipped = request.headers["content-encoding"] === "gzip";

      envelopes.push((isZipped ? gunzipSync(raw) : raw).toString("utf8"));
      response.end("{}");
    });
  });

const createFailingApp = (): Server =>
  createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", `http://${LOOPBACK}`);
    const name = `POST ${pathname}`;

    void Sentry.startSpan({ name, op: "http.server" }, async () => {
      await readBody(request);
      Sentry.getIsolationScope().setTransactionName(name);
      Sentry.captureException(new Error(`synthetic failure at ${pathname}`));
    }).then(() => response.end("{}"));
  });

const post = async (origin: string, path: string, marks: Marks): Promise<void> => {
  const response = await fetch(`${origin}${path}?probe=${marks.query}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-synthetic": marks.header,
      cookie: `visit=${marks.cookie}`,
      authorization: `Bearer ${marks.secret}`,
    },
    body: JSON.stringify({ probe: marks.body }),
  });

  await response.text();
};

const eventAt = (kind: string, path: string): SentryEvent => {
  const event = envelopes
    .flatMap((envelope) => envelope.split("\n"))
    .filter((line) => line.startsWith("{"))
    .map((line): SentryEvent => JSON.parse(line))
    .find(
      ({ type, exception, transaction }) =>
        transaction === `POST ${path}` &&
        (kind === "transaction" ? type === "transaction" : exception !== undefined),
    );

  if (event === undefined) {
    throw new Error(`Sentry got no ${kind} of ${path}`);
  }

  return event;
};

const headerAttributesOf = (event: SentryEvent): string[] =>
  Object.keys(event.contexts?.trace?.data ?? {}).filter((name) =>
    name.startsWith(HEADER_ATTRIBUTE_PREFIX),
  );

beforeAll(async () => {
  for (const name of ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"]) {
    vi.stubEnv(name, undefined);
  }

  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", `http://publickey@${await listen(createSink())}/1`);
  initSentryServer();

  const origin = `http://${await listen(createFailingApp())}`;

  for (const [path, marks] of marksByPath) {
    await post(origin, path, marks);
  }

  await Sentry.flush(FLUSH_TIMEOUT_MS);
});

afterAll(async () => {
  await Sentry.close(FLUSH_TIMEOUT_MS);
  vi.unstubAllEnvs();

  for (const server of servers) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

describe.each(CRON_PATHS)("what Sentry gets of a failure at %s", (path) => {
  it.each(["error", "transaction"])("is the %s without the data of its request", (kind) => {
    const event = eventAt(kind, path);

    expect(event.request).toEqual({
      method: "POST",
      url: expect.stringMatching(new RegExp(`${path}$`)),
    });
    expect(headerAttributesOf(event)).toEqual([]);
  });

  it("holds no query of the request in its own events, and nothing else of it in any envelope", () => {
    const { query, ...others } = marksOf(path);
    const own = JSON.stringify([eventAt("error", path), eventAt("transaction", path)]);
    const sent = envelopes.join("\n");

    expect({
      hasQueryInOwnEvents: own.includes(query),
      inAnyEnvelope: Object.entries(others).filter(([, mark]) => sent.includes(mark)),
    }).toEqual({ hasQueryInOwnEvents: false, inAnyEnvelope: [] });
  });

  it("holds the secret of the job in no envelope", () => {
    expect(envelopes.join("\n")).not.toContain(marksOf(path).secret);
  });
});

describe("what Sentry gets of a failure outside the scheduled jobs", () => {
  it.each(["error", "transaction"])("is the %s with its request, all but the body", (kind) => {
    const { header, query, body } = marksOf(CONTROL_PATH);
    const event = eventAt(kind, CONTROL_PATH);

    expect(event.request).toMatchObject({
      method: "POST",
      headers: { "x-synthetic": header },
      url: expect.stringContaining(query),
    });
    expect(JSON.stringify(event.request?.query_string)).toContain(query);
    expect(event.request).not.toHaveProperty("data");
    expect(JSON.stringify(event)).not.toContain(body);
  });

  it("keeps the header attributes of its trace", () => {
    expect(headerAttributesOf(eventAt("transaction", CONTROL_PATH))).toContain(
      `${HEADER_ATTRIBUTE_PREFIX}x_synthetic`,
    );
  });
});
