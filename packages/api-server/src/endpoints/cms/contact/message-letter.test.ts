import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createContactSubmissionSchema } from "@repo/contracts/cms/contact";

import { type AllLogged, watchAllLogged } from "../../../test/all-logged";
import {
  COACH_NAME,
  createContactStand,
  listMessages,
  MESSAGE,
  WORDS_OF_VISITOR,
} from "../../../test/contact-messages";
import {
  mail,
  MAIL_FROM,
  MAIL_REPLY_TO,
  REFUSED,
  RESEND_SENTENCE,
} from "../../../test/scripted-mail";

import * as recipientModule from "./head-coach-recipient";
import { cmsContactInboundApi } from "./inbound";
import { cmsLeadInboundApi } from "./lead-inbound";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../../test/scripted-mail")).mailEnv);

const QUERY_SENTENCE = "Invalid prisma.user.findFirst() invocation";

const stand = createContactStand();

let logged: AllLogged;

beforeAll(stand.open);

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await stand.clear();
});

afterAll(stand.close);

const write = (overrides: Partial<typeof MESSAGE> = {}) =>
  cmsContactInboundApi.createSubmission(
    createContactSubmissionSchema.parse({ ...MESSAGE, ...overrides }),
  );

describe("a message of the contact form", () => {
  it("brings one letter to the head coach under the key of its row", async () => {
    const coach = await stand.createHeadCoach();
    const { id } = await write();
    const letter = mail.takeOne();

    expect(letter).toMatchObject({
      to: { email: coach.email },
      from: { email: MAIL_FROM },
      answersTo: MAIL_REPLY_TO,
      subject: "New message from the site",
      idempotencyKey: `contact:${id}`,
    });
    expect(letter.text).toContain(`Hi ${COACH_NAME},`);
    expect(letter.text).toContain("Quicksilver mornings\nare what I train for");
    expect((await listMessages()).map((row) => row.id)).toEqual([id]);
    expect(logged.lines).toEqual([]);
  });

  it("brings the letter without a program as well", async () => {
    await stand.createHeadCoach({ name: null });

    const { name, contact, message } = MESSAGE;
    const { id, program } = await cmsContactInboundApi.createSubmission({ name, contact, message });
    const letter = mail.takeOne();

    expect(letter.idempotencyKey).toBe(`contact:${id}`);
    expect(letter.text).toMatch(/^Hi,$/m);
    expect(letter.text).not.toContain("Program:");
    expect(program).toBeNull();
  });

  it("goes out with the sender and the reply address of the lead's letter", async () => {
    await stand.createHeadCoach();
    await cmsLeadInboundApi.createLead({ contact: MESSAGE.contact, program: MESSAGE.program });

    const lead = mail.takeOne();

    await write();

    const { from, answersTo, to } = mail.takeOne();

    expect({ from, answersTo, to }).toEqual({
      from: lead.from,
      answersTo: lead.answersTo,
      to: lead.to,
    });
  });
});

type Trouble = {
  trouble: string;
  hasCoach: boolean;
  cause: () => void;
  level: "info" | "warn" | "error";
  event: string;
  fields: object;
};

const UNEXPECTED = {
  level: "error" as const,
  event: "contact.notify_failed",
  fields: { code: "unexpected_error" },
};

const TROUBLES: Trouble[] = [
  {
    trouble: "no head coach",
    hasCoach: false,
    cause: () => undefined,
    level: "info",
    event: "contact.no_head_coach",
    fields: {},
  },
  {
    trouble: "no configuration of the mail",
    hasCoach: true,
    cause: () => mail.takeConfigurationAway(),
    level: "warn",
    event: "contact.email_config_missing",
    fields: {},
  },
  {
    trouble: "a refusal of Resend",
    hasCoach: true,
    cause: () => mail.answerWith(REFUSED),
    level: "error",
    event: "contact.email_send_failed",
    fields: { status: 422, code: "validation_error" },
  },
  {
    trouble: "a broken connection",
    hasCoach: true,
    cause: () => mail.answerWith({ thrown: new Error(RESEND_SENTENCE) }),
    level: "error",
    event: "contact.email_send_failed",
    fields: { status: null, code: "unexpected_error" },
  },
  {
    trouble: "a failed query for the coach",
    hasCoach: true,
    cause: () => {
      vi.spyOn(recipientModule, "readHeadCoach").mockRejectedValue(new Error(QUERY_SENTENCE));
    },
    ...UNEXPECTED,
  },
  {
    trouble: "a failure of the rendering",
    hasCoach: true,
    cause: () => mail.breakRendering(),
    ...UNEXPECTED,
  },
];

const writeIn = async ({ hasCoach, cause }: Trouble) => {
  const coach = hasCoach ? await stand.createHeadCoach() : null;

  cause();

  return { coach, answer: await write() };
};

describe("a message whose letter does not go", () => {
  it.each(TROUBLES)("is answered and kept as today: $trouble", async (trouble) => {
    const { answer } = await writeIn(trouble);
    const [row, ...others] = await listMessages();

    expect(answer).toEqual({
      id: row?.id,
      ...MESSAGE,
      status: "NEW",
      notes: null,
      createdAt: row?.createdAt,
      updatedAt: row?.updatedAt,
    });
    expect(row).toMatchObject({ ...MESSAGE, notes: null });
    expect(others).toEqual([]);
  });

  it.each(TROUBLES)("is one line with the row and a code: $trouble", async (trouble) => {
    const { coach, answer } = await writeIn(trouble);
    const { level, event, fields } = trouble;

    expect(logged.lines).toEqual([{ level, event, data: { submissionId: answer.id, ...fields } }]);
    expect(
      logged.leaksOf(
        ...WORDS_OF_VISITOR,
        RESEND_SENTENCE,
        QUERY_SENTENCE,
        coach?.email,
        COACH_NAME,
      ),
    ).toEqual([]);
  });

  it("does not keep the visitor waiting longer than three seconds", async () => {
    await stand.createHeadCoach();
    mail.answerWith("SILENCE");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const answers: string[] = [];
    const writing = write().then(({ id }) => answers.push(id));

    await mail.untilHeard(writing);

    const heard = mail.take();

    await vi.advanceTimersByTimeAsync(2_900);

    const early = [...answers];

    await vi.advanceTimersByTimeAsync(100);
    await writing;

    expect(heard).toHaveLength(1);
    expect(early).toEqual([]);
    expect(logged.lines).toEqual([
      {
        level: "error",
        event: "contact.email_send_failed",
        data: { submissionId: answers[0], status: null, code: "not_awaited" },
      },
    ]);
  });
});

describe("a message whose row cannot be written", () => {
  it("fails as today and sends nothing", async () => {
    await stand.createHeadCoach();

    await expect(
      cmsContactInboundApi.createSubmission({ ...MESSAGE, message: "a zero\u0000byte" }),
    ).rejects.toThrow();

    expect(mail.take()).toEqual([]);
    expect(logged.lines).toEqual([]);
    expect(await listMessages()).toEqual([]);
  });
});
