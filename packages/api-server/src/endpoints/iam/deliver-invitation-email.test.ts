import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { mail, REFUSED, RESEND_SENTENCE } from "../../test/scripted-mail";
import { sha256Hex } from "../../utils";

import {
  deliverInvitationEmail,
  inviteUrlOf,
  linkHoursOf,
  sendInvitationEmail,
} from "./send-invitation-email";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const TOKEN = "a-plain-token-of-the-link";
const HOUR_MS = 3_600_000;
const INVITATION = {
  userId: "user-7",
  recipientEmail: "anna@example.com",
  recipientName: "Anna",
  plainToken: TOKEN,
  expiresInHours: 72,
};

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("inviteUrlOf", () => {
  it.each<[language: string | undefined, query: string]>([
    ["uk", "?lang=uk"],
    ["en", "?lang=en"],
    [undefined, ""],
  ])("is the page of the link on the platform: %s", (language, query) => {
    expect(inviteUrlOf(TOKEN, language)).toBe(`http://localhost:3002/invite/${TOKEN}${query}`);
  });
});

describe("linkHoursOf", () => {
  it.each<[minutes: number, hours: number]>([
    [72 * 60, 72],
    [72 * 60 - 20, 72],
    [89, 1],
    [91, 2],
    [10, 1],
    [-60, 1],
  ])("rounds %s minutes to the hours that a letter names, never below one", (minutes, hours) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00.000Z") });

    expect(linkHoursOf(new Date(Date.now() + (minutes * HOUR_MS) / 60))).toBe(hours);
  });
});

describe("deliverInvitationEmail", () => {
  it.each(["uk", "en"])(
    "sends the invitation of today under a key of its link: %s",
    async (language) => {
      expect(await deliverInvitationEmail({ ...INVITATION, language })).toEqual({ kind: "SENT" });

      const letter = mail.takeOne();

      await sendInvitationEmail({ ...INVITATION, language });

      const { subject, html, text, to, from, answersTo } = mail.takeOne();

      expect(letter).toMatchObject({ subject, html, text, to, from, answersTo });
      expect(letter.idempotencyKey).toBe(`invitation:${sha256Hex(TOKEN)}`);
    },
  );

  it("gives back a refusal, throws nothing and logs nothing", async () => {
    mail.answerWith(REFUSED);

    expect(await deliverInvitationEmail(INVITATION)).toEqual({
      kind: "FAILED",
      status: 422,
      code: "validation_error",
    });
    expect(logged.text()).toBe("");
  });
});

describe("sendInvitationEmail", () => {
  it("logs and throws as today, for the first invitation and the coach's", async () => {
    mail.answerWith(REFUSED);
    await sendInvitationEmail(INVITATION);

    expect(logged.lines).toEqual([
      {
        level: "error",
        event: "invite.email_send_failed",
        data: { userId: "user-7", reason: RESEND_SENTENCE },
      },
    ]);

    mail.takeConfigurationAway();

    await expect(sendInvitationEmail(INVITATION)).rejects.toMatchObject({ statusCode: 500 });
  });
});
