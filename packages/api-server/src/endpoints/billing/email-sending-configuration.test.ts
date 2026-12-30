import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import type { BillingObservers } from "../../test/billing-observers";
import { createOwedEmail, type OwedEmail, readEmail } from "../../test/owed-email-fixtures";
import { CARD_TOKEN } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { ACCEPTED, refusalOf } from "../../test/scripted-resend";

const resend = await vi.hoisted(async () => {
  const { startScriptedResend } = await import("../../test/scripted-resend");
  const server = await startScriptedResend();

  vi.stubEnv("RESEND_BASE_URL", server.url);

  return server;
});

const VARIABLES = { RESEND_API_KEY: "synthetic-api-key", EMAIL_FROM: "noreply@example.test" };
const NAMES = ["RESEND_API_KEY", "EMAIL_FROM", "EMAIL_REPLY_TO", "SKIP_ENV_VALIDATION"];
const WORDS_OF_RESEND = "synthetic words of the provider";

const ids = createBillingFixtureIds();

beforeEach(() => {
  resend.heard.length = 0;
  resend.replyWith(ACCEPTED);
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await cleanupBillingFixtures(ids);
});

afterAll(async () => {
  await resend.stop();
});

type Sent = { observers: BillingObservers; errors: string[]; told: string };

const sendOnServerWith = async (variables: Record<string, string>, now: Date): Promise<Sent> => {
  vi.restoreAllMocks();
  vi.resetModules();

  for (const name of NAMES) {
    vi.stubEnv(name, undefined);
  }

  for (const [name, value] of Object.entries({ ...variables, RESEND_BASE_URL: resend.url })) {
    vi.stubEnv(name, value);
  }

  const { observeBilling, textOf } = await import("../../test/billing-observers");
  const { sendOwedEmails } = await import("./email-sending");
  const { sendBillingEmail } = await import("./email-sender-lazy");
  const observers = observeBilling();
  const printed = (["log", "info", "warn", "error"] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation(() => undefined),
  );

  await sendOwedEmails(
    { sendEmail: sendBillingEmail, now: () => now },
    { limit: 100, deadline: after(now, MS_PER_MINUTE), isFirstTryOnly: false },
  );

  return {
    observers,
    errors: observers.lines.filter(({ level }) => level === "error").map(({ message }) => message),
    told: textOf([observers.lines, observers.reports, printed.flatMap(({ mock }) => mock.calls)]),
  };
};

const WRONG_VARIABLES: [name: string, variables: Record<string, string>][] = [
  ["no variable at all", {}],
  ["no key", { EMAIL_FROM: VARIABLES.EMAIL_FROM }],
  ["an empty key", { ...VARIABLES, RESEND_API_KEY: "" }],
  ["an empty sender's address", { ...VARIABLES, EMAIL_FROM: "" }],
  ["a malformed sender's address", { ...VARIABLES, EMAIL_FROM: "not-an-address" }],
  ["a malformed address for replies", { ...VARIABLES, EMAIL_REPLY_TO: "not-an-address" }],
];

describe("a server whose email variables are wrong", () => {
  it.each(WRONG_VARIABLES)(
    "sends nothing, counts no try and says so once; once they are right the email goes out: %s",
    async (_name, variables) => {
      const crowd = [
        await createOwedEmail(ids, "ACTIVE"),
        await createOwedEmail(ids, "CHARGE_FAILED"),
      ];
      const { errors, observers } = await sendOnServerWith(variables, PURCHASE_NOW);

      expect(errors).toEqual(["billing.email.not_configured"]);
      expect(observers.reports).toHaveLength(1);
      expect(resend.heard).toEqual([]);
      expect(await Promise.all(crowd.map(readEmail))).toMatchObject([
        { attempts: 0, triedAt: null, firstTriedAt: null, settledAt: null },
        { attempts: 0, triedAt: null, firstTriedAt: null, settledAt: null },
      ]);

      const later = await sendOnServerWith(VARIABLES, after(PURCHASE_NOW, MS_PER_HOUR));

      expect(later.errors).toEqual([]);
      expect(resend.heard.map(({ headers }) => headers["idempotency-key"]).sort()).toEqual(
        crowd.map(({ email }) => email.eventKey).sort(),
      );
      expect(await Promise.all(crowd.map(readEmail))).toMatchObject([
        { outcome: "SENT" },
        { outcome: "SENT" },
      ]);
    },
  );

  it.each(WRONG_VARIABLES)("says nothing while nothing is owed: %s", async (_name, variables) => {
    const { errors, observers } = await sendOnServerWith(variables, PURCHASE_NOW);

    expect(errors).toEqual([]);
    expect(observers.reports).toEqual([]);
  });
});

const secretsOf = ({ buyer, subscription }: OwedEmail): string[] => [
  buyer.email,
  buyer.name ?? "",
  CARD_TOKEN,
  subscription.cardToken ?? "",
  WORDS_OF_RESEND,
];

describe("what is told of an email that Resend did not take", () => {
  it.each([
    ["a refused email", 422, "validation_error", "HTTP_422:validation_error"],
    ["a refused key", 403, "validation_error", null],
    ["a failure", 500, "internal_server_error", null],
  ])(
    "holds no address, no name, no card and no word of Resend: %s",
    async (_name, status, code, failureCode) => {
      const owed = await createOwedEmail(ids, "ACTIVE");
      const secrets = secretsOf(owed);
      const told: string[] = [];

      resend.replyWith(refusalOf(status, code, `${WORDS_OF_RESEND} about ${owed.buyer.email}`));

      for (const hours of [0, 1, 2]) {
        const sent = await sendOnServerWith(VARIABLES, after(PURCHASE_NOW, hours * MS_PER_HOUR));

        told.push(sent.told, JSON.stringify(await readEmail(owed)));
      }

      expect(resend.heard).toHaveLength(3);
      expect(secrets).not.toContain("");
      expect(secrets.filter((secret) => told.join("\n").includes(secret))).toEqual([]);

      if (failureCode !== null) {
        expect(await readEmail(owed)).toMatchObject({ failureCode, outcome: "GIVEN_UP" });
      }
    },
  );
});
