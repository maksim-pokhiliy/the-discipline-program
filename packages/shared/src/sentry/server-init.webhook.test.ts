import { createServer, type IncomingMessage, type Server } from "node:http";
import { type AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";

import * as Sentry from "@sentry/nextjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { initSentryServer } from "./server-init";

const LOOPBACK = "127.0.0.1";
const WEBHOOK_PATH = "/api/billing/monobank/webhook";
const CONTROL_PATH = "/api/control/orders";
const ADDRESS_ALONE = { path: "/api/billing/monobank/by-address", route: "/synthetic/by-address" };
const NAME_ALONE = { path: "/api/control/by-name", route: "/api/billing/monobank/by-name" };
const HEADER_ATTRIBUTE_PREFIX = "http.request.header.";
const FLUSH_TIMEOUT_MS = 5_000;
const SERVER_ERROR_STATUS = 500;

type Secrets = {
  cardToken: string;
  signature: string;
  cookie: string;
  bearer: string;
  query: string;
};

type SentryEvent = {
  type?: string;
  transaction?: string;
  exception?: { values: { value: string }[] };
  request?: {
    method?: string;
    url?: string;
    data?: unknown;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    query_string?: unknown;
  };
  contexts?: { trace?: { data?: Record<string, unknown> } };
};

const createSecrets = (): Secrets => ({
  cardToken: `card-${crypto.randomUUID()}-a+b/c=`,
  signature: `sign-${crypto.randomUUID()}+/==`,
  cookie: `visit-${crypto.randomUUID()}+/==`,
  bearer: `bearer-${crypto.randomUUID()}`,
  query: `query-${crypto.randomUUID()}`,
});

const webhookSecrets = createSecrets();
const controlSecrets = createSecrets();
const addressSecrets = createSecrets();
const nameSecrets = createSecrets();
const ROUTE_BY_PATH = new Map([ADDRESS_ALONE, NAME_ALONE].map(({ path, route }) => [path, route]));
const envelopes: string[] = [];
const servers: Server[] = [];

const readByEvents = (request: IncomingMessage): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });

const listen = async (server: Server): Promise<string> => {
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, LOOPBACK, resolve);
  });

  const { port } = server.address() as AddressInfo;

  return `${LOOPBACK}:${port}`;
};

const createSink = (): Server =>
  createServer((request, response) => {
    void readByEvents(request).then((raw) => {
      const isZipped = request.headers["content-encoding"] === "gzip";

      envelopes.push((isZipped ? gunzipSync(raw) : raw).toString("utf8"));
      response.end("{}");
    });
  });

const failureAt = (path: string): string => `synthetic failure at ${path}`;

const createFailingApp = (): Server =>
  createServer((request, response) => {
    const { pathname: path } = new URL(request.url ?? "/", `http://${LOOPBACK}`);
    const name = `${request.method} ${ROUTE_BY_PATH.get(path) ?? path}`;

    void Sentry.startSpan({ name, op: "http.server" }, async () => {
      await readByEvents(request);
      Sentry.getIsolationScope().setTransactionName(name);
      Sentry.captureException(new Error(failureAt(path)));
    }).then(() => {
      response.writeHead(SERVER_ERROR_STATUS);
      response.end("{}");
    });
  });

const post = async (origin: string, path: string, secrets: Secrets): Promise<void> => {
  const response = await fetch(`${origin}${path}?probe=${secrets.query}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-sign": secrets.signature,
      cookie: `visit=${encodeURIComponent(secrets.cookie)}`,
      authorization: `Bearer ${secrets.bearer}`,
    },
    body: JSON.stringify({ walletData: { cardToken: secrets.cardToken } }),
  });

  await response.text();
};

const formsOf = (value: string): string[] => [
  value,
  encodeURIComponent(value),
  new URLSearchParams([["", value]]).toString().slice(1),
  Buffer.from(value, "utf8").toString("base64"),
];

const readEvents = (): SentryEvent[] =>
  envelopes
    .flatMap((envelope) => envelope.split("\n"))
    .filter((line) => line.startsWith("{"))
    .map((line): SentryEvent => JSON.parse(line));

const errorAt = (path: string): SentryEvent | undefined =>
  readEvents().find(({ exception }) => exception?.values[0]?.value === failureAt(path));

const transactionAt = (path: string): SentryEvent | undefined =>
  readEvents().find(
    ({ type, transaction }) => type === "transaction" && transaction === `POST ${path}`,
  );

const headerAttributesOf = (event: SentryEvent | undefined): string[] =>
  Object.keys(event?.contexts?.trace?.data ?? {}).filter((name) =>
    name.startsWith(HEADER_ATTRIBUTE_PREFIX),
  );

beforeAll(async () => {
  for (const name of ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"]) {
    vi.stubEnv(name, undefined);
  }

  vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", `http://publickey@${await listen(createSink())}/1`);
  initSentryServer();

  const origin = `http://${await listen(createFailingApp())}`;

  await post(origin, WEBHOOK_PATH, webhookSecrets);
  await post(origin, CONTROL_PATH, controlSecrets);
  await post(origin, ADDRESS_ALONE.path, addressSecrets);
  await post(origin, NAME_ALONE.path, nameSecrets);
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

describe("what Sentry gets of a failure at the webhook of Monobank", () => {
  it.each([
    ["card token of the body", webhookSecrets.cardToken],
    ["signature", webhookSecrets.signature],
    ["cookie", webhookSecrets.cookie],
    ["bearer token", webhookSecrets.bearer],
  ])("holds the %s in no envelope, neither raw nor encoded", (_name, secret) => {
    const sent = envelopes.join("\n");

    expect(formsOf(secret).filter((form) => sent.includes(form))).toEqual([]);
  });

  it("holds no request header among the attributes of its trace", () => {
    const transaction = transactionAt(WEBHOOK_PATH);

    expect(headerAttributesOf(transaction)).toEqual([]);
    expect(transaction?.contexts?.trace?.data).toMatchObject({ "sentry.op": "http.server" });
  });

  it.each([
    ["error", errorAt],
    ["transaction", transactionAt],
  ])("is still the %s with its method and its path", (_name, eventAt) => {
    expect(eventAt(WEBHOOK_PATH)).toMatchObject({
      transaction: `POST ${WEBHOOK_PATH}`,
      request: { method: "POST", url: expect.stringContaining(WEBHOOK_PATH) },
    });
  });
});

describe("the query string of a failure that Sentry gets", () => {
  it.each([
    ["error", errorAt],
    ["transaction", transactionAt],
  ])("is not in the %s of the webhook, and is in the one of another path", (_name, eventAt) => {
    expect(eventAt(WEBHOOK_PATH)?.request).toMatchObject({ method: "POST" });
    expect(eventAt(WEBHOOK_PATH)?.request?.query_string).toBeUndefined();
    expect(JSON.stringify(eventAt(CONTROL_PATH)?.request?.query_string)).toContain(
      controlSecrets.query,
    );
  });
});

describe("the address of a failure that Sentry gets", () => {
  it.each([
    ["error", errorAt],
    ["transaction", transactionAt],
  ])("has no query in the %s of the webhook, and has it at another path", (_name, eventAt) => {
    const address = new URL(eventAt(WEBHOOK_PATH)?.request?.url ?? "");

    expect(address).toMatchObject({ pathname: WEBHOOK_PATH, search: "" });
    expect(eventAt(CONTROL_PATH)?.request?.url).toContain(controlSecrets.query);
  });
});

describe("a failure that Sentry knows as Monobank's by one mark alone", () => {
  it.each([
    ["its address", ADDRESS_ALONE, addressSecrets],
    ["the name of its transaction", NAME_ALONE, nameSecrets],
  ])("holds no secret when that is %s", (_name, { path, route }, secrets) => {
    const sent = envelopes.join("\n");
    const hidden = [secrets.cardToken, secrets.signature, secrets.cookie];

    expect(errorAt(path)).toMatchObject({ transaction: `POST ${route}` });
    expect(transactionAt(route)).toMatchObject({
      request: { url: expect.stringContaining(path) },
    });
    expect(hidden.flatMap(formsOf).filter((form) => sent.includes(form))).toEqual([]);
  });
});

describe("what Sentry gets of a failure at another path", () => {
  it.each([
    ["error", errorAt],
    ["transaction", transactionAt],
  ])("is the %s with its method and headers, and without its body", (_name, eventAt) => {
    const request = eventAt(CONTROL_PATH)?.request;

    expect(request).toMatchObject({
      method: "POST",
      headers: { "x-sign": controlSecrets.signature },
    });
    expect(request).not.toHaveProperty("data");
  });

  it.each([
    ["card token of the body", controlSecrets.cardToken],
    ["cookie", controlSecrets.cookie],
    ["bearer token", controlSecrets.bearer],
  ])("holds the %s in no envelope, neither raw nor encoded", (_name, secret) => {
    const sent = envelopes.join("\n");

    expect(formsOf(secret).filter((form) => sent.includes(form))).toEqual([]);
  });

  it("keeps the other request headers among the attributes of its trace", () => {
    expect(headerAttributesOf(transactionAt(CONTROL_PATH))).toContain(
      `${HEADER_ATTRIBUTE_PREFIX}x_sign`,
    );
  });
});
