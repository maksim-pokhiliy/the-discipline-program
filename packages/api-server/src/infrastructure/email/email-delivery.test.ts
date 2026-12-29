import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACCEPTED,
  refusalOf,
  type ResendReply,
  type ScriptedResend,
  startScriptedResend,
} from "../../test/scripted-resend";

import type * as Delivery from "./email-delivery";

const TIMEOUT_MS = 10_000;
const ADDRESS = "athlete@example.test";
const KEY = "active:purchase-1";
const EMAIL = {
  subject: "Payment received: Strength Block",
  html: "<p>paid</p>",
  text: "paid",
};
const VARIABLES = { RESEND_API_KEY: "synthetic-api-key", EMAIL_FROM: "noreply@example.test" };
const NAMES = ["RESEND_API_KEY", "EMAIL_FROM", "EMAIL_REPLY_TO", "SKIP_ENV_VALIDATION"];

let resend: ScriptedResend;

beforeAll(async () => {
  resend = await startScriptedResend();
});

beforeEach(() => {
  vi.resetModules();
  resend.heard.length = 0;
  resend.replyWith(ACCEPTED);

  for (const name of NAMES) {
    vi.stubEnv(name, undefined);
  }

  vi.stubEnv("RESEND_BASE_URL", resend.url);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await resend.stop();
});

const loadDelivery = (variables: Record<string, string>): Promise<typeof Delivery> => {
  for (const [name, value] of Object.entries(variables)) {
    vi.stubEnv(name, value);
  }

  return import("./email-delivery");
};

const deliverWith = async (
  variables: Record<string, string> = VARIABLES,
): Promise<Delivery.EmailDelivery> =>
  (await loadDelivery(variables)).deliverEmail({
    to: { email: ADDRESS },
    email: EMAIL,
    idempotencyKey: KEY,
  });

const watchLog = async (): Promise<() => unknown[]> => {
  const { logger } = await import("@repo/shared");
  const spies = [
    ...(["debug", "info", "warn", "error"] as const).map((level) =>
      vi.spyOn(logger, level).mockImplementation(() => undefined),
    ),
    ...(["debug", "info", "log", "warn", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    ),
  ];

  return () => spies.flatMap(({ mock }) => mock.calls);
};

describe("an email that Resend took", () => {
  it("is SENT, with its key, its words and the addresses of the server's variables", async () => {
    const replyTo = "coach@example.test";

    expect(await deliverWith({ ...VARIABLES, EMAIL_REPLY_TO: replyTo })).toEqual({ kind: "SENT" });
    expect(resend.heard).toHaveLength(1);
    expect(resend.heard[0]?.headers).toMatchObject({ "idempotency-key": KEY });
    expect(resend.heard[0]?.email).toEqual({
      ...EMAIL,
      from: VARIABLES.EMAIL_FROM,
      to: ADDRESS,
      reply_to: replyTo,
    });
  });
});

describe("a server without the email variables", () => {
  it.each<[string, Record<string, string>]>([
    ["no variable at all", {}],
    ["the key alone", { RESEND_API_KEY: VARIABLES.RESEND_API_KEY }],
    ["the sender's address alone", { EMAIL_FROM: VARIABLES.EMAIL_FROM }],
    ["an empty key", { ...VARIABLES, RESEND_API_KEY: "" }],
    ["an empty sender's address", { ...VARIABLES, EMAIL_FROM: "" }],
  ])("answers NOT_CONFIGURED and sends nothing with %s", async (_name, variables) => {
    expect(await deliverWith(variables)).toEqual({ kind: "NOT_CONFIGURED" });
    expect(resend.heard).toEqual([]);
  });
});

const refused = (
  status: number,
  code: string,
): [name: string, reply: ResendReply, status: number, code: string] => [
  `${String(status)} ${code}`,
  refusalOf(status, code, `synthetic words about ${ADDRESS}`),
  status,
  code,
];

const FAILURES: [name: string, reply: ResendReply, status: number | null, code: string][] = [
  [
    "400 for a malformed key",
    refusalOf(400, "validation_error", "API key is invalid"),
    400,
    "invalid_api_key",
  ],
  refused(400, "validation_error"),
  refused(400, "invalid_idempotency_key"),
  refused(401, "missing_api_key"),
  refused(403, "validation_error"),
  refused(409, "invalid_idempotent_request"),
  refused(409, "concurrent_idempotent_requests"),
  refused(422, "validation_error"),
  refused(429, "rate_limit_exceeded"),
  refused(500, "internal_server_error"),
  ["502 with an html body", { status: 502, body: "<html></html>" }, 502, "application_error"],
  ["a cut connection", "CUT", null, "application_error"],
];

describe("an email that Resend did not take", () => {
  it.each(FAILURES)(
    "is FAILED with the status and the name alone, and nothing is logged: %s",
    async (_name, reply, status, code) => {
      const readLog = await watchLog();

      resend.replyWith(reply);

      expect(await deliverWith()).toEqual({ kind: "FAILED", status, code });
      expect(resend.heard).toHaveLength(1);
      expect(readLog()).toEqual([]);
    },
  );

  it("is FAILED after ten seconds of silence, and not before", async () => {
    const { deliverEmail } = await loadDelivery(VARIABLES);
    const answers: Delivery.EmailDelivery[] = [];

    resend.replyWith("SILENCE");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const delivery = deliverEmail({ to: { email: ADDRESS }, email: EMAIL, idempotencyKey: KEY });
    const answered = delivery.then((answer) => answers.push(answer));

    await resend.untilHeard(answered);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(answers).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    await answered;
    expect(answers).toEqual([{ kind: "FAILED", status: null, code: "timeout" }]);
  });
});
