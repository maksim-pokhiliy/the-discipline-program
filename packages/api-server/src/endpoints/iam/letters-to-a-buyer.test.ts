import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { readLanguageOf, setLanguage } from "../../test/buyer-language-fixtures";
import { addressIn, languageIn, takeLetter, takeLetters } from "../../test/caught-letters";
import {
  createAdmin,
  inviteByCoach,
  openAccountByOrder,
  TYPED_NAME,
} from "../../test/named-accounts";
import {
  cleanupOrderFixtures,
  createHolder,
  deleteAccount,
  newEmail,
  setPassword,
} from "../../test/order-fixtures";

import { iamPasswordResetApi } from "./password-reset";
import { sendInvitationEmail } from "./send-invitation-email";
import { sendPasswordResetEmail } from "./send-password-reset-email";
import { iamUserAdminApi } from "./users-admin";

vi.mock("@repo/email", async (importOriginal) => {
  const { catchLetter } = await import("../../test/caught-letters");

  return {
    ...(await importOriginal<object>()),
    createResendEmailService: () => ({ send: catchLetter }),
  };
});

vi.mock("@repo/env/email", async () => {
  const { EMAIL_ENV } = await import("../../test/caught-letters");

  return { emailEnv: EMAIL_ENV };
});

const INVITATION = { uk: "Запрошення до The Discipline Program", en: "You've been invited" };
const RESET = { uk: "Встанови новий пароль", en: "Reset your password" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
  takeLetters();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Send = (account: User) => Promise<unknown>;

const askForReset: Send = ({ email }) => iamPasswordResetApi.request(email);

const repeatInvitation: Send = async ({ id }) =>
  iamUserAdminApi.resendInvite((await createAdmin(ids)).id, id);

const LETTERS: [name: string, send: Send][] = [
  ["a reset", askForReset],
  ["the admin's repeat of the invitation", repeatInvitation],
];

describe("a letter to an account that a purchase opened", () => {
  it.each(LETTERS)("names nobody while there is no password: %s", async (_name, send) => {
    const { account } = await openAccountByOrder(ids);

    await send(account);

    const letter = takeLetter();

    expect(account.name).toBe(TYPED_NAME);
    expect(letter.to).toEqual({ email: account.email });
    expect(textOf(letter)).not.toContain(TYPED_NAME.split(" ")[0]);
    expect(letter.text).toMatch(/^Hi,$/m);
  });

  it("names its holder once he has set a password: a reset", async () => {
    const { account } = await openAccountByOrder(ids);

    await setPassword(account.id);
    await askForReset(account);

    expect(takeLetter().text).toContain(`Hi ${TYPED_NAME},`);
  });
});

describe("a letter to an account that a coach or an admin made", () => {
  it.each(LETTERS)("names him without a password: %s", async (_name, send) => {
    await send(await inviteByCoach(ids));

    expect(takeLetter().text).toContain(`Hi ${TYPED_NAME},`);
  });
});

const inviteFirst = async () => {
  const email = newEmail();
  const admin = await createAdmin(ids);

  await iamUserAdminApi.createUser(admin.id, {
    email,
    name: TYPED_NAME,
    role: UserRole.ATHLETE,
    timezone: "UTC",
    coachIds: [],
  });

  return takeLetter();
};

describe("the first invitation of an admin", () => {
  it("prints the name that was typed", async () => {
    expect((await inviteFirst()).text).toContain(`Hi ${TYPED_NAME},`);
  });

  it("is English, and its link names that language", async () => {
    const letter = await inviteFirst();

    expect(addressIn(letter)).toMatch(/^http:\/\/localhost:3002\/invite\/[\w-]+\?lang=en$/);
    expect([languageIn(letter), letter.subject]).toEqual(["en", INVITATION.en]);
  });
});

describe("the admin's repeat of an invitation", () => {
  it.each<{ locale: string | null; language: "uk" | "en" }>([
    { locale: "uk", language: "uk" },
    { locale: "en", language: "en" },
    { locale: null, language: "en" },
    { locale: "pl", language: "en" },
  ])(
    "is in $language for an account in $locale, and so is its link",
    async ({ locale, language }) => {
      const account = await inviteByCoach(ids);

      await setLanguage(account.id, locale);
      await repeatInvitation(account);

      const letter = takeLetter();
      const address = addressIn(letter) ?? "";

      expect(address).toMatch(
        new RegExp(`^http://localhost:3002/invite/[\\w-]+\\?lang=${language}$`),
      );
      expect(letter.html).toContain(address);
      expect([languageIn(letter), letter.subject]).toEqual([language, INVITATION[language]]);
    },
  );
});

type Asked = {
  locale: string | null;
  asked: string | undefined;
  language: "uk" | "en";
};

const ASKED: Asked[] = [
  { locale: "uk", asked: undefined, language: "uk" },
  { locale: "uk", asked: "en", language: "uk" },
  { locale: "en", asked: "uk", language: "en" },
  { locale: null, asked: "uk", language: "uk" },
  { locale: null, asked: undefined, language: "en" },
  { locale: null, asked: "pl", language: "en" },
  { locale: "pl", asked: "uk", language: "en" },
];

describe("the letter of a reset", () => {
  it.each(ASKED)(
    "is in $language for an account in $locale when $asked was asked, and so is its link",
    async ({ locale, asked, language }) => {
      const { id, email } = await createHolder(ids);

      await setLanguage(id, locale);
      await iamPasswordResetApi.request(email, asked);

      const letter = takeLetter();
      const address = addressIn(letter) ?? "";

      expect(address).toMatch(
        new RegExp(`^http://localhost:3002/reset-password/[\\w-]+\\?lang=${language}$`),
      );
      expect(letter.html).toContain(address);
      expect([languageIn(letter), letter.subject]).toEqual([language, RESET[language]]);
      expect(await readLanguageOf(id)).toBe(locale);
    },
  );

  it("does not leave for an address without an account or with a deleted one", async () => {
    const holder = await createHolder(ids);

    await deleteAccount(holder, new Date());
    await iamPasswordResetApi.request(holder.email, "uk");
    await iamPasswordResetApi.request(newEmail(), "uk");

    expect(takeLetters()).toEqual([]);
  });
});

describe("a letter that is sent without a language", () => {
  const input = {
    userId: "a-user",
    recipientEmail: "reader@example.test",
    recipientName: TYPED_NAME,
    plainToken: "a-plain-token",
    expiresInHours: 1,
  };

  it.each([
    ["an invitation", sendInvitationEmail, "invite", INVITATION.en],
    ["a reset", sendPasswordResetEmail, "reset-password", RESET.en],
  ])("is English, and its link names none: %s", async (_name, send, path, subject) => {
    await send(input);

    const letter = takeLetter();

    expect(addressIn(letter)).toBe(`http://localhost:3002/${path}/a-plain-token`);
    expect([languageIn(letter), letter.subject]).toEqual(["en", subject]);
  });
});
