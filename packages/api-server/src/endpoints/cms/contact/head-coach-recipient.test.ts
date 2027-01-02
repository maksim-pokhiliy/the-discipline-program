import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../../test/all-logged";
import { COACH_NAME, createContactStand } from "../../../test/contact-messages";
import { cleanupRaw } from "../../../test/helpers";
import { mail, REFUSED, RESEND_SENTENCE } from "../../../test/scripted-mail";

import { readHeadCoach } from "./head-coach-recipient";
import { sendLeadNotificationEmail } from "./send-lead-notification-email";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../../test/scripted-mail")).mailEnv);

const LEAD = { program: "strength-base", contact: "tg:@athlete", message: "I want to join" };

const stand = createContactStand();

let logged: AllLogged;

beforeAll(stand.open);

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await stand.clear();
});

afterAll(stand.close);

describe("readHeadCoach", () => {
  it("gives the address and the name of the head coach", async () => {
    const { email } = await stand.createHeadCoach();

    expect(await readHeadCoach()).toEqual({ email, name: COACH_NAME });
  });

  it("gives null when there is none, or he is deleted", async () => {
    expect(await readHeadCoach()).toBeNull();

    const { id } = await stand.createHeadCoach();

    await cleanupRaw.user.update({ where: { id }, data: { deletedAt: new Date() } });

    expect(await readHeadCoach()).toBeNull();
  });
});

describe("the letter about a lead", () => {
  it("goes to the head coach as today, without a line in the log", async () => {
    const { email } = await stand.createHeadCoach();

    await sendLeadNotificationEmail(LEAD);

    const letter = mail.takeOne();

    expect(letter).toMatchObject({ to: { email }, subject: "New program lead" });
    expect(letter.idempotencyKey).toBeUndefined();
    expect(letter.text).toContain(`Hi ${COACH_NAME},`);
    expect(logged.lines).toEqual([]);
  });

  it.each<[name: string, hasCoach: boolean, cause: () => void, line: object]>([
    [
      "no head coach",
      false,
      () => undefined,
      { level: "info", event: "lead.no_head_coach", data: { program: LEAD.program } },
    ],
    [
      "no configuration",
      true,
      () => mail.takeConfigurationAway(),
      { level: "warn", event: "lead.email_config_missing", data: { program: LEAD.program } },
    ],
    [
      "a refusal",
      true,
      () => mail.answerWith(REFUSED),
      {
        level: "error",
        event: "lead.email_send_failed",
        data: { program: LEAD.program, reason: RESEND_SENTENCE },
      },
    ],
  ])("has the log lines of today: %s", async (_name, hasCoach, cause, line) => {
    if (hasCoach) {
      await stand.createHeadCoach();
    }

    cause();
    await sendLeadNotificationEmail(LEAD);

    expect(logged.lines).toEqual([line]);
  });
});
