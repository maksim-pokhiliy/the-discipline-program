import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { createAdminOf, createWithoutPassword, tokenInLetter } from "../../test/changed-address";
import { outcomeOf } from "../../test/concurrency";
import {
  cleanupOrderFixtures,
  createHolder,
  listLinksOf,
  listLiveLinksOf,
  useUpLetters,
} from "../../test/order-fixtures";
import { mail, REFUSED, RESEND_SENTENCE } from "../../test/scripted-mail";
import { sha256Hex } from "../../utils";

import { iamInviteTokenApi } from "./invite-token";
import { iamUserAdminApi } from "./users-admin";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const NAME = "Zoreslava Personenko";

const ids = createBillingFixtureIds();

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createInvited = async (): Promise<{ admin: User; person: User }> => ({
  admin: await createAdminOf(ids),
  person: await createWithoutPassword(ids, { name: NAME, locale: "uk" }),
});

const readExpiry = async (userId: string) => (await listLiveLinksOf(userId))[0]?.expiresAt;

describe("the admin's repeat of an invitation", () => {
  it("says SENT when Resend took the letter, which brings the new link", async () => {
    const { admin, person } = await createInvited();
    const answer = await iamUserAdminApi.resendInvite(admin.id, person.id);

    expect(answer).toEqual({ expiresAt: await readExpiry(person.id), letter: "SENT" });

    const letter = mail.takeOne();
    const plainToken = tokenInLetter(letter);

    expect(letter).toMatchObject({
      to: { email: person.email },
      subject: "Запрошення до The Discipline Program",
      idempotencyKey: `invitation:${sha256Hex(plainToken)}`,
    });
    await expect(iamInviteTokenApi.validate(plainToken)).resolves.toMatchObject({
      email: person.email,
    });
    expect(logged.linesOf("invite.email_send_failed")).toEqual([]);
  });

  it.each<[name: string, code: object, cause: () => void]>([
    [
      "Resend refuses it",
      { status: 422, code: "validation_error" },
      () => mail.answerWith(REFUSED),
    ],
    [
      "the connection breaks",
      { status: null, code: "unexpected_error" },
      () => mail.answerWith({ thrown: new Error(RESEND_SENTENCE) }),
    ],
    [
      "its rendering fails",
      { status: null, code: "unexpected_error" },
      () => mail.breakRendering(),
    ],
  ])("says NOT_CONFIRMED with the new link in the table: %s", async (_name, code, cause) => {
    const { admin, person } = await createInvited();

    cause();

    const [repeated] = await Promise.allSettled([
      iamUserAdminApi.resendInvite(admin.id, person.id),
    ]);

    expect(logged.linesOf("invite.email_send_failed")).toEqual([
      { level: "error", event: "invite.email_send_failed", data: { userId: person.id, ...code } },
    ]);
    expect(repeated).toEqual({
      status: "fulfilled",
      value: { expiresAt: await readExpiry(person.id), letter: "NOT_CONFIRMED" },
    });
    expect(await listLiveLinksOf(person.id)).toMatchObject([{ createdByAdminId: admin.id }]);
    expect(logged.leaksOf(person.email, NAME, RESEND_SENTENCE)).toEqual([]);
  });

  it("waits three seconds for the mail and no longer", async () => {
    const { admin, person } = await createInvited();

    mail.answerWith("SILENCE");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const answers: unknown[] = [];
    const repeating = outcomeOf(iamUserAdminApi.resendInvite(admin.id, person.id)).then((outcome) =>
      answers.push(outcome),
    );

    await mail.untilHeard(repeating);
    await vi.advanceTimersByTimeAsync(2_900);

    const early = [...answers];

    await vi.advanceTimersByTimeAsync(100);

    const inTime = [...answers];

    mail.acceptLate();
    await repeating;

    expect(inTime).toMatchObject([{ kind: "answered", answer: { letter: "NOT_CONFIRMED" } }]);
    expect(early).toEqual([]);
    expect(logged.linesOf("invite.email_send_failed").map(({ data }) => data)).toEqual([
      { userId: person.id, status: null, code: "not_awaited" },
    ]);
  });
});

type Refusal = [
  name: string,
  statusCode: number,
  prepare: (person: User) => Promise<unknown>,
  create: () => Promise<User>,
];

const REFUSALS: Refusal[] = [
  ["a user with a password", 409, async () => undefined, () => createHolder(ids)],
  [
    "a deleted user",
    404,
    async ({ id }) => iamUserAdminApi.deleteUser((await createAdminOf(ids)).id, id),
    () => createWithoutPassword(ids),
  ],
  [
    "a fourth letter in 24 hours",
    429,
    ({ id }) => useUpLetters(id, new Date()),
    () => createWithoutPassword(ids),
  ],
  [
    "a mail that is not configured",
    500,
    async () => mail.takeConfigurationAway(),
    () => createWithoutPassword(ids),
  ],
];

describe("a repeat of an invitation that is refused", () => {
  it.each(REFUSALS)(
    "issues nothing and sends nothing: %s",
    async (_name, statusCode, prepare, create) => {
      const [admin, person] = [await createAdminOf(ids), await create()];

      await prepare(person);

      const before = await listLinksOf(person.id);

      expect(await outcomeOf(iamUserAdminApi.resendInvite(admin.id, person.id))).toMatchObject({
        kind: "refused",
        statusCode,
      });
      expect(await listLinksOf(person.id)).toEqual(before);
      expect(mail.take()).toEqual([]);
    },
  );
});
