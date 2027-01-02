import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../../test/billing-helpers";
import { observeBilling, textOf } from "../../../test/billing-observers";
import { setLanguage } from "../../../test/buyer-language-fixtures";
import { addressIn, languageIn, takeLetter, takeLetters } from "../../../test/caught-letters";
import {
  createCoach,
  inviteByCoach,
  openAccountByOrder,
  TYPED_NAME,
} from "../../../test/named-accounts";
import { cleanupOrderFixtures, newEmail } from "../../../test/order-fixtures";

import { coachingCoachInviteApi } from "./index";

vi.mock("@repo/email", async (importOriginal) => {
  const { catchLetter } = await import("../../../test/caught-letters");

  return {
    ...(await importOriginal<object>()),
    createResendEmailService: () => ({ send: catchLetter }),
  };
});

vi.mock("@repo/env/email", async () => {
  const { EMAIL_ENV } = await import("../../../test/caught-letters");

  return { emailEnv: EMAIL_ENV };
});

const INVITATION = { uk: "Запрошення до The Discipline Program", en: "You've been invited" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
  takeLetters();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const repeatInvitation = async ({ id }: User) => {
  const coach = await createCoach(ids, id);

  await coachingCoachInviteApi.resend(coach.id, id);

  return takeLetter();
};

describe("a coach's repeat of an invitation", () => {
  it("names nobody on an account that a purchase opened, while there is no password", async () => {
    const { account } = await openAccountByOrder(ids);
    const letter = await repeatInvitation(account);

    expect(account.name).toBe(TYPED_NAME);
    expect(letter.to).toEqual({ email: account.email });
    expect(textOf(letter)).not.toContain(TYPED_NAME.split(" ")[0]);
    expect(letter.text).toMatch(/^Hi,$/m);
  });

  it("names the athlete whom a coach invited", async () => {
    const letter = await repeatInvitation(await inviteByCoach(ids));

    expect(letter.text).toContain(`Hi ${TYPED_NAME},`);
  });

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

      const letter = await repeatInvitation(account);
      const address = addressIn(letter) ?? "";

      expect(address).toMatch(
        new RegExp(`^http://localhost:3002/invite/[\\w-]+\\?lang=${language}$`),
      );
      expect(letter.html).toContain(address);
      expect([languageIn(letter), letter.subject]).toEqual([language, INVITATION[language]]);
    },
  );
});

describe("the first invitation of a coach", () => {
  const inviteFirst = async () => {
    const coach = await createCoach(ids);
    const email = newEmail();

    await coachingCoachInviteApi.create(coach.id, { email, name: TYPED_NAME });

    return takeLetter();
  };

  it("prints the name that was typed", async () => {
    expect((await inviteFirst()).text).toContain(`Hi ${TYPED_NAME},`);
  });

  it("is English, and its link names that language", async () => {
    const letter = await inviteFirst();

    expect(addressIn(letter)).toMatch(/^http:\/\/localhost:3002\/invite\/[\w-]+\?lang=en$/);
    expect([languageIn(letter), letter.subject]).toEqual(["en", INVITATION.en]);
  });
});
