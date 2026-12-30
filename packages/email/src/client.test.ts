import { createServer, type IncomingHttpHeaders, type Server } from "node:http";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Client from "./client";
import { type SendEmailInput } from "./port";

const LOOPBACK = "127.0.0.1";
const TIMEOUT_MS = 10_000;
const EMAIL: SendEmailInput = {
  from: { email: "noreply@example.test" },
  to: { email: "athlete@example.test" },
  subject: "Payment received: Strength Block",
  html: "<p>paid</p>",
  text: "paid",
};

type Reply = { status: number; body: string } | "SILENCE" | "CUT";

const ACCEPTED: Reply = { status: 200, body: JSON.stringify({ id: "email-1" }) };

const refusal = (status: number, name: string, message: string): Reply => ({
  status,
  body: JSON.stringify({ statusCode: status, name, message }),
});

const heard: IncomingHttpHeaders[] = [];

let reply: Reply = ACCEPTED;
let server: Server;
let createResendEmailService: typeof Client.createResendEmailService;

beforeAll(async () => {
  server = createServer((request, response) => {
    heard.push(request.headers);
    request.resume();
    request.on("end", () => {
      if (reply === "CUT") {
        request.socket.destroy();
      } else if (reply !== "SILENCE") {
        response.writeHead(reply.status, { "content-type": "application/json" }).end(reply.body);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));

  const address = server.address();

  if (address === null || typeof address === "string") {
    throw new Error("the server listens on no port");
  }

  vi.stubEnv("RESEND_BASE_URL", `http://${LOOPBACK}:${String(address.port)}`);
  ({ createResendEmailService } = await import("./client"));
});

beforeEach(() => {
  heard.length = 0;
  reply = ACCEPTED;
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const send = (input: SendEmailInput = EMAIL) =>
  createResendEmailService({ apiKey: "synthetic-api-key" }).send(input);

const failureOf = async (operation: Promise<unknown>): Promise<unknown> => {
  try {
    return { answered: await operation };
  } catch (error) {
    return error;
  }
};

describe("the key of an email", () => {
  it("goes to Resend as the header Idempotency-Key", async () => {
    await send({ ...EMAIL, idempotencyKey: "active:purchase-1" });

    expect(heard).toMatchObject([{ "idempotency-key": "active:purchase-1" }]);
  });

  it("is in no header of an email that was given none", async () => {
    expect(await send()).toEqual({ id: "email-1" });
    expect(heard).toHaveLength(1);
    expect(heard[0]).not.toHaveProperty("idempotency-key");
  });
});

const KEY_REFUSED = "API key is invalid";

const FAILURES: [name: string, answer: Reply, status: number | null, code: string][] = [
  ["a malformed key", refusal(400, "validation_error", KEY_REFUSED), 400, "invalid_api_key"],
  [
    "a 400 of the same name with other words",
    refusal(400, "validation_error", "The `to` field is invalid"),
    400,
    "validation_error",
  ],
  [
    "a 400 of another name with the words of a malformed key",
    refusal(400, "invalid_idempotency_key", KEY_REFUSED),
    400,
    "invalid_idempotency_key",
  ],
  [
    "a 401 with the words of a malformed key",
    refusal(401, "validation_error", KEY_REFUSED),
    401,
    "validation_error",
  ],
  ["a refused email", refusal(422, "validation_error", "bad"), 422, "validation_error"],
  [
    "another email under the same key",
    refusal(409, "invalid_idempotent_request", "used"),
    409,
    "invalid_idempotent_request",
  ],
  ["an html body", { status: 502, body: "<html></html>" }, 502, "application_error"],
  ["a cut connection", "CUT", null, "application_error"],
];

const sendInSilence = async (): Promise<unknown> => {
  reply = "SILENCE";
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

  const failure = failureOf(send());

  while (heard.length === 0) {
    await new Promise((resolve) => setImmediate(resolve));
  }

  await vi.advanceTimersByTimeAsync(TIMEOUT_MS);

  return failure;
};

describe("an email that did not go out", () => {
  it.each(FAILURES)("tells the status and the name: %s", async (_name, answer, status, code) => {
    reply = answer;

    expect(await failureOf(send())).toMatchObject({ name: "EmailSendError", status, code });
  });

  it("tells silence as a timeout without a status", async () => {
    expect(await sendInSilence()).toMatchObject({
      name: "EmailSendError",
      status: null,
      code: "timeout",
    });
  });
});

describe("the message of an email that did not go out", () => {
  it("is the one the present callers log for a refusal", async () => {
    reply = refusal(422, "validation_error", "The address is invalid");

    const failure = await failureOf(send());

    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({ message: "Resend send failed: The address is invalid" });
  });

  it("is the one the present callers log for a malformed key", async () => {
    reply = refusal(400, "validation_error", KEY_REFUSED);

    const failure = await failureOf(send());

    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({ message: "Resend send failed: API key is invalid" });
  });

  it("is the one the present callers log for silence", async () => {
    const failure = await sendInSilence();

    expect(failure).toBeInstanceOf(Error);
    expect(failure).toMatchObject({ message: "Resend send timed out after 10000ms" });
  });
});
