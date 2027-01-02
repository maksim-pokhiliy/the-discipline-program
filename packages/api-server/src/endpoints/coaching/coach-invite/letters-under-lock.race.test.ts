import { type Prisma, Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../../test/billing-helpers";
import { holdTransaction } from "../../../test/concurrency";
import {
  cleanupRaw,
  createTestAssignment,
  createTestCoach,
  createTestUser,
} from "../../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  createLink,
  listLinksOf,
  listLiveLinksOf,
  listLiveResetLinksOf,
  newEmail,
  useUpLetters,
} from "../../../test/order-fixtures";
import { queueBehind } from "../../../test/order-flows";
import { MS_PER_HOUR } from "../../../test/purchase-stand";
import { iamPasswordResetApi } from "../../iam/password-reset";
import * as sendModule from "../../iam/send-invitation-email";
import * as resetSender from "../../iam/send-password-reset-email";
import { iamUserAdminApi } from "../../iam/users-admin";

import { coachingCoachInviteApi } from "./index";

const ids = createBillingFixtureIds();
const sendInvitation = vi.spyOn(sendModule, "sendInvitationEmail");
const deliverInvitation = vi.spyOn(sendModule, "deliverInvitationEmail");
const sendReset = vi.spyOn(resetSender, "sendPasswordResetEmail");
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
  sendReset.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const holdLinksOf = (
  userId: string,
  work: (tx: Prisma.TransactionClient) => Promise<unknown> = async () => undefined,
) =>
  holdTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${userId}`}))`;
    await work(tx);
  });

const holdMoveOf = async (
  userId: string,
): Promise<{ to: string; held: Awaited<ReturnType<typeof holdLinksOf>> }> => {
  const to = newEmail();

  return {
    to,
    held: await holdLinksOf(userId, (tx) =>
      tx.user.update({ where: { id: userId }, data: { email: to } }),
    ),
  };
};

const createInvited = async () => {
  const account = await createAccount(ids);

  await createTestAssignment(coach.profile.id, account.id);

  return account;
};

const resends = [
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
] as const;

describe.each(resends)("a resend by %s", (_who, resend, listLetters) => {
  it("goes to the address the account has after the lock, not to the one before it", async () => {
    const account = await createInvited();
    const { to, held } = await holdMoveOf(account.id);
    const [outcome] = await queueBehind(held, [() => resend(account.id)]);

    expect(listLetters().map(([{ recipientEmail }]) => recipientEmail)).toEqual([to]);
    expect(outcome).toMatchObject({ status: "fulfilled" });
    expect(await listLiveLinksOf(account.id)).toHaveLength(1);
  });

  it("passes three times in 24 hours, the fourth is 429 with the words of today", async () => {
    const account = await createInvited();

    for (let count = 0; count < 3; count += 1) {
      await resend(account.id);
    }

    await expect(resend(account.id)).rejects.toMatchObject({
      statusCode: 429,
      message: "Too many resends in 24 hours",
    });
    expect(listLetters()).toHaveLength(3);
  });

  it("does not count a letter older than 24 hours", async () => {
    const account = await createInvited();
    const now = Date.now();

    for (const hours of [25, 2, 1]) {
      await createLink(account.id, { createdAt: new Date(now - hours * MS_PER_HOUR) });
    }

    await resend(account.id);

    expect(listLetters()).toHaveLength(1);
  });

  it("counts the letters of a purchase", async () => {
    const account = await createInvited();
    const before = await useUpLetters(account.id, new Date());

    await expect(resend(account.id)).rejects.toMatchObject({ statusCode: 429 });
    expect(await listLinksOf(account.id)).toEqual(before);
    expect(listLetters()).toEqual([]);
  });

  it("gives the last place to one of two at once, the other is 429", async () => {
    const account = await createInvited();
    const now = Date.now();

    await createLink(account.id, { createdAt: new Date(now - 2 * MS_PER_HOUR) });
    await createLink(account.id, { createdAt: new Date(now - MS_PER_HOUR) });

    const outcomes = await queueBehind(await holdLinksOf(account.id), [
      () => resend(account.id),
      () => resend(account.id),
    ]);

    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find(({ status }) => status === "rejected")).toMatchObject({
      reason: { statusCode: 429 },
    });
    expect(listLetters()).toHaveLength(1);
    expect(await listLinksOf(account.id)).toHaveLength(3);
  });
});

describe("a request for a new password", () => {
  it("sends nothing and issues no token when the address is changed while it waits", async () => {
    const account = await createAccount(ids);
    const { held } = await holdMoveOf(account.id);
    const [outcome] = await queueBehind(held, [() => iamPasswordResetApi.request(account.email)]);

    expect(sendReset).not.toHaveBeenCalled();
    expect(await listLiveResetLinksOf(account.id)).toEqual([]);
    expect(outcome).toEqual({ status: "fulfilled", value: undefined });
  });

  it.each([
    ["with a password", createHolder],
    ["without a password", createAccount],
  ])("reaches an ordinary account %s as today", async (_name, make) => {
    const account = await make(ids);

    await iamPasswordResetApi.request(account.email);

    expect(sendReset.mock.calls).toEqual([
      [
        expect.objectContaining({
          userId: account.id,
          recipientEmail: account.email,
          recipientName: account.name,
          expiresInHours: 1,
        }),
      ],
    ]);
    expect(await listLiveResetLinksOf(account.id)).toHaveLength(1);
  });

  it("leaves another account's lock alone", async () => {
    const [account, neighbour] = [await createHolder(ids), await createHolder(ids)];
    const held = await holdLinksOf(neighbour.id);

    try {
      await iamPasswordResetApi.request(account.email);
    } finally {
      await held.commit();
    }

    expect(await cleanupRaw.passwordResetToken.count({ where: { userId: account.id } })).toBe(1);
  });
});
