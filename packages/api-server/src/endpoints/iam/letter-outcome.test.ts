import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type EmailDelivery } from "../../infrastructure/email/email-delivery";
import { type AllLogged, watchAllLogged } from "../../test/all-logged";

import { tellLetterOutcome } from "./letter-outcome";

const SENTENCE = "The mailbox anna@example.com is on the suppression list";
const CONTEXT = { event: "a.letter_failed", userId: "user-7" };

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const NOT_SENT: [name: string, code: object, deliver: () => Promise<EmailDelivery>][] = [
  [
    "a refusal of Resend",
    { status: 422, code: "validation_error" },
    async () => ({ kind: "FAILED", status: 422, code: "validation_error" }),
  ],
  [
    "a wait that was cut",
    { status: null, code: "not_awaited" },
    async () => ({ kind: "FAILED", status: null, code: "not_awaited" }),
  ],
  [
    "no configuration",
    { status: null, code: "NOT_CONFIGURED" },
    async () => ({ kind: "NOT_CONFIGURED" }),
  ],
  [
    "anything thrown later",
    { status: null, code: "unexpected_error" },
    () => Promise.reject(new Error(SENTENCE)),
  ],
  [
    "anything thrown at once",
    { status: null, code: "unexpected_error" },
    () => {
      throw new Error(SENTENCE);
    },
  ],
  [
    "a value thrown that is no error",
    { status: null, code: "unexpected_error" },
    () => Promise.reject(SENTENCE),
  ],
];

describe("tellLetterOutcome", () => {
  it("is SENT for a letter that Resend took, without a line", async () => {
    expect(await tellLetterOutcome(async () => ({ kind: "SENT" }), CONTEXT)).toBe("SENT");
    expect(logged.text()).toBe("");
  });

  it.each(NOT_SENT)("is NOT_CONFIRMED with one line for %s", async (_name, code, deliver) => {
    expect(await tellLetterOutcome(deliver, CONTEXT)).toBe("NOT_CONFIRMED");
    expect(logged.lines).toEqual([
      {
        level: "error",
        event: "a.letter_failed",
        data: { userId: "user-7", ...code },
      },
    ]);
    expect(logged.leaksOf(SENTENCE, "anna@example.com")).toEqual([]);
  });
});
