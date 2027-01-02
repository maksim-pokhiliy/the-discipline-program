import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createWithoutPassword,
  INVITE_LINK,
  pictureOf,
  readUser,
} from "../../test/changed-address";
import { outcomeOf } from "../../test/concurrency";
import {
  cleanupOrderFixtures,
  createHolder,
  listLiveLinksOf,
  newEmail,
} from "../../test/order-fixtures";
import { mail, REFUSED, RESEND_SENTENCE } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const SUBJECT = { en: "Your account has a new email", uk: "Новий email твого акаунта" };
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

const moveByAdmin = async (person: User, rest: { name?: string; role?: UserRole } = {}) => {
  const [admin, to] = [await createAdminOf(ids), newEmail()];

  return { admin, to, answer: await changeUser(admin.id, person.id, { email: to, ...rest }) };
};

describe("the letter after a change of the address", () => {
  it("is one, to the new address, with the link that is in the table: no password", async () => {
    const person = await createWithoutPassword(ids, { name: NAME, locale: "uk" });
    const { to } = await moveByAdmin(person);
    const letter = mail.takeOne();
    const { tokenVersion } = await readUser(person.id);

    expect(letter).toMatchObject({
      to: { email: to },
      subject: SUBJECT.uk,
      idempotencyKey: `address:${person.id}:${String(tokenVersion)}`,
    });
    expect(letter.text).toContain(
      `Твій акаунт у The Discipline Program тепер прив’язано до ${to}.`,
    );
    expect(letter.text).toContain(`Привіт, ${NAME}!`);
    expect(INVITE_LINK.exec(letter.text ?? "")?.[2]).toBe("uk");
    expect(await listLiveLinksOf(person.id)).toHaveLength(1);
  });

  it("is one, to the new address, with the way to the sign-in: a password", async () => {
    const person = await createHolder(ids, { name: NAME });
    const { to } = await moveByAdmin(person);
    const letter = mail.takeOne();

    expect(letter).toMatchObject({ to: { email: to }, subject: SUBJECT.en });
    expect(letter.text).toContain(`Your account at The Discipline Program is now linked to ${to}.`);
    expect(letter.text).toContain("Your password is the same.");
    expect(letter.text).toContain("http://localhost:3002/login?lang=en");
    expect(letter.text).not.toMatch(INVITE_LINK);
  });

  it("calls the person by the name that the same request gives him", async () => {
    const person = await createHolder(ids, { name: "Typed Wrong" });

    await moveByAdmin(person, { name: NAME });

    const letter = mail.takeOne();

    expect(letter.text).toContain(`Hi ${NAME},`);
    expect(letter.text).not.toContain("Typed Wrong");
  });

  it("calls nobody by a name that only a buyer typed", async () => {
    const person = await createWithoutPassword(ids, { name: NAME, isNameFromPurchase: true });

    await moveByAdmin(person);

    const letter = mail.takeOne();

    expect(letter.text).toMatch(/^Hi,$/m);
    expect(`${letter.subject}${letter.html}${letter.text ?? ""}`).not.toContain(
      NAME.split(" ")[0] ?? NAME,
    );
  });

  it("calls him by the corrected name: no password, a name that no buyer typed", async () => {
    const person = await createWithoutPassword(ids, { name: "Typed Wrong" });

    await moveByAdmin(person, { name: NAME });

    const letter = mail.takeOne();

    expect(letter.text).toContain(`Hi ${NAME},`);
    expect(letter.text).not.toContain("Typed Wrong");
  });

  it("calls him by no name, also a corrected one: no password, a name that a buyer typed", async () => {
    const person = await createWithoutPassword(ids, {
      name: "Typed Wrong",
      isNameFromPurchase: true,
    });

    await moveByAdmin(person, { name: NAME });

    const letter = mail.takeOne();

    expect(letter.text).toMatch(/^Hi,$/m);
    expect(`${letter.subject}${letter.html}${letter.text ?? ""}`).not.toMatch(
      /Zoreslava|Personenko|Typed Wrong/,
    );
    expect((await readUser(person.id)).name).toBe(NAME);
  });

  it("follows the role that the same request gives him", async () => {
    const person = await createHolder(ids);

    await moveByAdmin(person, { role: UserRole.ADMIN });

    const letter = mail.takeOne();

    expect(letter.text).toContain("Your password is the same.");
    expect(letter.text).not.toContain("http://localhost:3002");
  });

  it("has another key after every change", async () => {
    const [admin, person] = [await createAdminOf(ids), await createHolder(ids)];

    for (const to of [newEmail(), newEmail(), person.email]) {
      await changeUser(admin.id, person.id, { email: to });
    }

    expect(new Set(mail.take().map(({ idempotencyKey }) => idempotencyKey)).size).toBe(3);
  });
});

type Trouble = [name: string, code: { status: number | null; code: string }, cause: () => void];

const TROUBLES: Trouble[] = [
  ["Resend refuses it", { status: 422, code: "validation_error" }, () => mail.answerWith(REFUSED)],
  [
    "the connection breaks",
    { status: null, code: "unexpected_error" },
    () => mail.answerWith({ thrown: new Error(RESEND_SENTENCE) }),
  ],
  [
    "the mail is not configured",
    { status: null, code: "NOT_CONFIGURED" },
    () => mail.takeConfigurationAway(),
  ],
  ["its rendering fails", { status: null, code: "unexpected_error" }, () => mail.breakRendering()],
];

const PEOPLE: [name: string, create: () => Promise<User>, liveLinks: number][] = [
  ["with a password", () => createHolder(ids, { name: NAME }), 0],
  ["without a password", () => createWithoutPassword(ids, { name: NAME }), 1],
];

const CASES = TROUBLES.flatMap(([trouble, code, cause]) =>
  PEOPLE.map(([account, create, liveLinks]) => ({
    trouble,
    account,
    code,
    cause,
    create,
    liveLinks,
  })),
);

describe("a change whose letter did not go", () => {
  it.each(CASES)(
    "stands and says so: $trouble, an account $account",
    async ({ code, cause, create, liveLinks }) => {
      const person = await create();

      cause();

      const { to, answer } = await moveByAdmin(person);

      expect(answer).toMatchObject({ email: to, letter: "NOT_CONFIRMED" });
      expect((await pictureOf(person.id)).user.email).toBe(to);
      expect(await listLiveLinksOf(person.id)).toHaveLength(liveLinks);
      expect(logged.linesOf("user.address_letter_failed")).toEqual([
        {
          level: "error",
          event: "user.address_letter_failed",
          data: { userId: person.id, ...code },
        },
      ]);
      expect(logged.leaksOf(to, person.email, NAME, RESEND_SENTENCE)).toEqual([]);
    },
  );

  it("waits three seconds for the mail and no longer", async () => {
    const person = await createHolder(ids);
    const [admin, to] = [await createAdminOf(ids), newEmail()];

    mail.answerWith("SILENCE");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const answers: unknown[] = [];
    const changing = outcomeOf(changeUser(admin.id, person.id, { email: to })).then((outcome) =>
      answers.push(outcome),
    );

    await mail.untilHeard(changing);
    await vi.advanceTimersByTimeAsync(2_900);

    const early = [...answers];

    await vi.advanceTimersByTimeAsync(100);
    await changing;

    expect(answers).toMatchObject([changedTo(to, "NOT_CONFIRMED")]);
    expect(early).toEqual([]);
    expect((await readUser(person.id)).email).toBe(to);
    expect(logged.linesOf("user.address_letter_failed").map(({ data }) => data)).toEqual([
      { userId: person.id, status: null, code: "not_awaited" },
    ]);
  });
});
