import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { changeUser, createAdminOf } from "../../test/changed-address";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import {
  cleanupOrderFixtures,
  createOrderStand,
  createOrderStandWithoutPassword,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { buyAsAthlete, LINK_IN_LETTER, sendLetters } from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const changeAddressOf = async ({ buyer }: OrderStand): Promise<string> => {
  const to = newEmail();

  await changeUser((await createAdminOf(ids)).id, buyer.id, { email: to });

  return to;
};

describe("a letter of a purchase owed when the address is changed", () => {
  it("goes to the new address, and without the link that the change withdrew", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await buyAsAthlete(stand);

    const to = await changeAddressOf(stand);
    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters.map((letter) => letter.to)).toEqual([{ email: to }]);
    expect(letters[0]?.email.text).not.toMatch(LINK_IN_LETTER);
  });

  it("goes to the new address of an athlete with a password", async () => {
    const stand = await createOrderStand(ids);

    await buyAsAthlete(stand);

    const to = await changeAddressOf(stand);

    expect((await sendLetters(stand, createFakeEmail())).map((letter) => letter.to)).toEqual([
      { email: to },
    ]);
  });

  it("is asked again under its key and counts as sent when its first try had no answer", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { email: old } = stand.buyer;
    const owedMail = createFakeEmail();

    await buyAsAthlete(stand);
    owedMail.answerNext(failedWith(null, "timeout"), failedWith(409, "invalid_idempotent_request"));

    const [first] = await sendLetters(stand, owedMail);
    const to = await changeAddressOf(stand);

    stand.clock.advance(MS_PER_HOUR);

    const [again, ...others] = await sendLetters(stand, owedMail);

    expect(first?.to).toEqual({ email: old });
    expect(others).toEqual([]);
    expect(again).toMatchObject({ to: { email: to }, idempotencyKey: first?.idempotencyKey });
    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ outcome: "SENT" }]);
  });
});
