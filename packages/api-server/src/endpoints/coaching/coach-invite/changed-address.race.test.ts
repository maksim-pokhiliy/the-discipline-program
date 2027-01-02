import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../../test/all-logged";
import { createBillingFixtureIds } from "../../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createCoachOf,
  createWithoutPassword,
  tokenInLetter,
} from "../../../test/changed-address";
import { createTestAssignment } from "../../../test/helpers";
import { holdLinksOf, raceBehind } from "../../../test/lock-queue";
import { cleanupOrderFixtures, listLiveLinksOf, newEmail } from "../../../test/order-fixtures";
import { mail, REFUSED, RESEND_SENTENCE } from "../../../test/scripted-mail";
import { iamInviteTokenApi } from "../../iam/invite-token";

import { coachingCoachInviteApi } from "./index";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../../test/scripted-mail")).mailEnv);

const ids = createBillingFixtureIds();

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createInvited = async (): Promise<{ coach: User; person: User }> => {
  const person = await createWithoutPassword(ids);
  const { user: coach, coachId } = await createCoachOf(ids);

  await createTestAssignment(coachId, person.id);

  return { coach, person };
};

const createRace = async () => {
  const { coach, person } = await createInvited();
  const [admin, to] = [await createAdminOf(ids), newEmail()];

  return {
    coach,
    person,
    admin,
    to,
    held: await holdLinksOf(person.id),
    change: () => changeUser(admin.id, person.id, { email: to }),
    repeat: () => coachingCoachInviteApi.resend(coach.id, person.id),
  };
};

describe("a change of the address beside the coach's repeat of the invitation", () => {
  it("kills the link that was written first", async () => {
    const { person, admin, to, held, change, repeat } = await createRace();
    const [repeated, changed] = await raceBehind(held, [repeat, change]);

    expect({ changed, repeated }).toMatchObject({
      changed: changedTo(to),
      repeated: { kind: "answered" },
    });

    const old = mail.take().find((letter) => letter.address === person.email);

    await expect(
      iamInviteTokenApi.validate(tokenInLetter({ text: old?.text })),
    ).rejects.toMatchObject({ statusCode: 410 });
    expect(await listLiveLinksOf(person.id)).toMatchObject([{ createdByAdminId: admin.id }]);
  });

  it("has its link replaced by a letter to the new address when it was first", async () => {
    const { coach, person, to, held, change, repeat } = await createRace();
    const [changed, repeated] = await raceBehind(held, [change, repeat]);

    expect({ changed, repeated }).toMatchObject({
      changed: changedTo(to),
      repeated: { kind: "answered" },
    });
    expect(mail.take().map((letter) => letter.address)).toEqual([to, to]);
    expect(await listLiveLinksOf(person.id)).toMatchObject([{ createdByAdminId: coach.id }]);
  });
});

describe("the coach's repeat of an invitation whose letter did not go", () => {
  it("answers and logs as today", async () => {
    const { coach, person } = await createInvited();

    mail.answerWith(REFUSED);

    const answer = await coachingCoachInviteApi.resend(coach.id, person.id);
    const [link] = await listLiveLinksOf(person.id);

    expect(answer).toEqual({ expiresAt: link?.expiresAt });
    expect(logged.linesOf("invite.email_send_failed")).toEqual([
      {
        level: "error",
        event: "invite.email_send_failed",
        data: { userId: person.id, reason: RESEND_SENTENCE },
      },
    ]);
  });
});
