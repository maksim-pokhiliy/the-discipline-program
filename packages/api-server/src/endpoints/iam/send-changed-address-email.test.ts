import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { mail, MAIL_FROM, MAIL_REPLY_TO, REFUSED } from "../../test/scripted-mail";
import { sha256Hex } from "../../utils";

import { deliverChangedAddressEmail } from "./send-changed-address-email";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const NAME = "Zoreslava Personenko";
const ADDRESS = "anna@example.com";
const TOKEN = "a-plain-token-of-the-link";
const HOUR_MS = 3_600_000;
const PLATFORM = "http://localhost:3002";
const WORDS = {
  noPassword:
    "Your account has no password yet. Set it with the button below, and you can sign in.",
  samePassword: "Use this email to sign in from now on. Your password is the same.",
  unknownPassword:
    "If you do not know the password, choose “Forgot password?” on the sign-in page and set a new one.",
};

type Account = Parameters<typeof deliverChangedAddressEmail>[0]["account"];

const accountOf = (overrides: Partial<Account> = {}): Account => ({
  id: "user-7",
  email: ADDRESS,
  name: NAME,
  role: "ATHLETE",
  password: "$2a$12$a-stored-hash",
  locale: "en",
  isNameFromPurchase: false,
  tokenVersion: 9,
  ...overrides,
});

const deliver = (account: Account) =>
  deliverChangedAddressEmail({
    account,
    link:
      account.password === null
        ? { plainToken: TOKEN, expiresAt: new Date(Date.now() + 72 * HOUR_MS) }
        : null,
  });

const addressesIn = (text = ""): string[] => text.match(/https?:\/\/\S+/g) ?? [];

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const ROLES: User["role"][] = ["ATHLETE", "COACH", "HEAD_COACH", "ADMIN"];

describe("the letter to a new address of an account without a password", () => {
  it.each(ROLES)("has the link that sets one: %s", async (role) => {
    expect(await deliver(accountOf({ role, password: null }))).toEqual({ kind: "SENT" });

    const { subject, text } = mail.takeOne();

    expect(subject).toBe("Your account has a new email");
    expect(text).toContain(WORDS.noPassword);
    expect(text).toContain("This invitation link expires in 72 hours.");
    expect(addressesIn(text)).toContain(`${PLATFORM}/invite/${TOKEN}?lang=en`);
    expect(text).not.toContain(WORDS.samePassword);
  });
});

describe("the letter to a new address of an account with a password", () => {
  it.each(ROLES.filter((role) => role !== "ADMIN"))("leads to the sign-in: %s", async (role) => {
    expect(await deliver(accountOf({ role }))).toEqual({ kind: "SENT" });

    const { subject, text } = mail.takeOne();

    expect(subject).toBe("Your account has a new email");
    expect(text).toContain(WORDS.samePassword);
    expect(text).toContain(WORDS.unknownPassword);
    expect(addressesIn(text)).toContain(`${PLATFORM}/login?lang=en`);
    expect(text).not.toContain(WORDS.noPassword);
  });

  it("leads nowhere for an ADMIN", async () => {
    expect(await deliver(accountOf({ role: "ADMIN" }))).toEqual({ kind: "SENT" });

    const { html, text } = mail.takeOne();

    expect(text).toContain(`Your account at The Discipline Program is now linked to ${ADDRESS}.`);
    expect(text).toContain(WORDS.samePassword);
    expect(text).not.toContain(WORDS.unknownPassword);
    expect(addressesIn(text)).toEqual([]);
    expect(html).not.toContain(`${PLATFORM}/`);
  });
});

describe("the language, the name and the envelope of the letter to a new address", () => {
  it.each<[locale: string | null, password: string | null, link: string, words: string]>([
    ["uk", null, `/invite/${TOKEN}?lang=uk`, "В акаунті ще немає пароля."],
    ["uk", "a-hash", "/login?lang=uk", "Відтепер входь із цим email. Пароль той самий."],
    [null, "a-hash", "/login?lang=en", WORDS.samePassword],
    ["fr", null, `/invite/${TOKEN}?lang=en`, WORDS.noPassword],
  ])("follow the account: locale %s, password %s", async (locale, password, link, words) => {
    await deliver(accountOf({ locale, password }));

    const { text } = mail.takeOne();

    expect(text).toContain(words);
    expect(addressesIn(text)).toContain(`${PLATFORM}${link}`);
  });

  it.each<[name: string, account: Partial<Account>, isNamed: boolean]>([
    ["a name that a buyer typed, no password", { isNameFromPurchase: true, password: null }, false],
    ["a name that a buyer typed, a password", { isNameFromPurchase: true }, true],
    ["a name of an invitation, no password", { password: null }, true],
  ])("call him by a name that is confirmed: %s", async (_name, account, isNamed) => {
    await deliver(accountOf(account));

    const { html, text = "" } = mail.takeOne();

    expect(text).toContain(isNamed ? `Hi ${NAME},` : "Hi,");
    expect(`${html}${text}`.includes("Zoreslava")).toBe(isNamed);
  });

  it.each([null, "a-hash"])(
    "go out once under a key without a token or an address: password %s",
    async (password) => {
      await deliver(accountOf({ password }));

      const letter = mail.takeOne();

      expect(letter).toMatchObject({
        to: { email: ADDRESS },
        from: { email: MAIL_FROM },
        answersTo: MAIL_REPLY_TO,
        idempotencyKey: "address:user-7:9",
      });
      expect(letter.idempotencyKey).not.toContain(sha256Hex(TOKEN));
    },
  );

  it("give back what became of it and log nothing", async () => {
    mail.answerWith(REFUSED);

    expect(await deliver(accountOf())).toEqual({
      kind: "FAILED",
      status: 422,
      code: "validation_error",
    });
    expect(logged.text()).toBe("");
  });
});
