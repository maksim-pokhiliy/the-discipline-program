import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { prisma } from "../../../db/client";
import { createBillingFixtureIds } from "../../../test/billing-helpers";
import { createGate, untilBlockedOrSettled } from "../../../test/concurrency";
import { cleanupRaw, createTestCoach } from "../../../test/helpers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  newEmail,
  readAccount,
} from "../../../test/order-fixtures";
import { BUYER_NAME } from "../../../test/order-flows";
import { createPendingAthleteInTx } from "../../iam/account-by-email";
import * as sendModule from "../../iam/send-invitation-email";

import { coachingCoachInviteApi } from "./index";

const RACE_TIMEOUT_MS = 20_000;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupOrderFixtures(ids);
});

describe("a purchase beside a coach's invitation of the same address", () => {
  beforeAll(() => {
    vi.spyOn(sendModule, "sendInvitationEmail").mockResolvedValue(undefined);
    vi.spyOn(sendModule, "resolveInviteEmailConfig").mockReturnValue({
      apiKey: "test-key",
      from: { email: "test@example.com" },
    });
  });

  afterAll(() => {
    vi.restoreAllMocks();
  });

  it("ends with one account, the coach's, when the invitation was first", async () => {
    const email = newEmail();
    const coach = await createInvitingCoach(ids);
    const gate = createGate();
    const invitation = cleanupRaw.$transaction(
      async (tx) => {
        const invited = await tx.user.create({ data: { email, name: "Invited Name" } });

        await tx.athleteProfile.create({ data: { userId: invited.id } });
        await tx.userInviteToken.create({
          data: {
            userId: invited.id,
            createdByAdminId: coach.id,
            tokenHash: `test-${crypto.randomUUID()}`,
            expiresAt: new Date(Date.now() + RACE_TIMEOUT_MS),
          },
        });
        await gate.pass();

        return invited;
      },
      { timeout: RACE_TIMEOUT_MS },
    );

    await gate.reached;

    const purchase = prisma.$transaction(
      (tx) => createPendingAthleteInTx(tx, { email, name: BUYER_NAME }),
      { timeout: RACE_TIMEOUT_MS },
    );

    await untilBlockedOrSettled("users", purchase);
    gate.open();

    const [invited, found] = await Promise.all([invitation, purchase]);

    expect(found).toEqual({ userId: invited.id, isCreated: false });
    expect(await readAccount(email)).toMatchObject({ id: invited.id, name: "Invited Name" });
  });

  it("refuses the invitation as a duplicate and keeps the buyer's account when the purchase was first", async () => {
    const email = newEmail();
    const { user: coach } = await createTestCoach();

    ids.planCreatorIds.push(coach.id);

    const gate = createGate();
    const purchase = prisma.$transaction(
      async (tx) => {
        const made = await createPendingAthleteInTx(tx, { email, name: BUYER_NAME });

        await gate.pass();

        return made;
      },
      { timeout: RACE_TIMEOUT_MS },
    );

    await Promise.race([gate.reached, purchase]);

    const invitation = coachingCoachInviteApi.create(coach.id, { email, name: "Invited Name" });

    await untilBlockedOrSettled("users", invitation);
    gate.open();

    await expect(invitation).rejects.toMatchObject({ statusCode: 409 });
    expect(await readAccount(email)).toMatchObject({
      id: (await purchase).userId,
      name: BUYER_NAME,
    });
  });
});
