import { Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../../test/billing-helpers";
import { holdTransaction } from "../../../test/concurrency";
import { createTestAssignment, createTestCoach, createTestUser } from "../../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  listLinksOf,
  PASSWORD_HASH,
} from "../../../test/order-fixtures";
import { queueBehind } from "../../../test/order-flows";
import * as sendModule from "../../iam/send-invitation-email";
import { iamUserAdminApi } from "../../iam/users-admin";

import { coachingCoachInviteApi } from "./index";

const ids = createBillingFixtureIds();
const sendInvitation = vi.spyOn(sendModule, "sendInvitationEmail");
const deliverInvitation = vi.spyOn(sendModule, "deliverInvitationEmail");
let adminId: string;
let coach: Awaited<ReturnType<typeof createTestCoach>>;

beforeAll(async () => {
  vi.spyOn(sendModule, "resolveInviteEmailConfig").mockReturnValue({
    apiKey: "test-key",
    from: { email: "test@example.com" },
  });
  adminId = (await createTestUser({ role: Role.ADMIN })).id;
  coach = await createTestCoach();
  ids.planCreatorIds.push(adminId, coach.user.id);
});

beforeEach(() => {
  sendInvitation.mockReset().mockResolvedValue(undefined);
  deliverInvitation.mockReset().mockResolvedValue({ kind: "SENT" });
});

afterAll(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a repeated invitation that waits while the account gets its password", () => {
  it.each([
    [
      "an admin",
      (userId: string) => iamUserAdminApi.resendInvite(adminId, userId),
      () => deliverInvitation.mock.calls,
    ],
    [
      "the coach",
      (userId: string) => coachingCoachInviteApi.resend(coach.user.id, userId),
      () => sendInvitation.mock.calls,
    ],
  ])("is 409 for %s and issues no link", async (_who, resend, listLetters) => {
    const account = await createAccount(ids);

    await createTestAssignment(coach.profile.id, account.id);

    const held = await holdTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${account.id}`}))`;
      await tx.user.update({ where: { id: account.id }, data: { password: PASSWORD_HASH } });
    });
    const [outcome] = await queueBehind(held, [() => resend(account.id)]);

    expect(outcome).toMatchObject({ status: "rejected", reason: { statusCode: 409 } });
    expect(await listLinksOf(account.id)).toEqual([]);
    expect(listLetters()).toEqual([]);
  });
});
