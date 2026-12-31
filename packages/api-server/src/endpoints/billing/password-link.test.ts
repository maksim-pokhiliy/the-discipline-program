import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  createOrderStandWithoutPassword,
  listLinksOf,
  type OrderStand,
  useUpLetters,
} from "../../test/order-fixtures";
import { buyAsAthlete, LINK_IN_LETTER, sendLetters } from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { MS_PER_MINUTE } from "../../test/purchase-stand";
import { iamInviteTokenApi } from "../iam/invite-token";

import { oweEmail } from "./owed-email";
import { oweLetterAgainInTx } from "./password-link";

const TODAYS_BUTTON = "Open your profile";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const askAgain = ({ clock }: OrderStand, purchaseId: string): Promise<void> =>
  prisma.$transaction((tx) => oweLetterAgainInTx(tx, purchaseId, clock.now()));

const owedKindsOf = async (userId: string) =>
  (await listEmailsOf(userId)).map(({ kind, outcome }) => ({ kind, outcome }));

describe("a letter asked for again", () => {
  it("takes the place of an unsent letter about a payment and of no other letter", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, clock } = stand;
    const { purchase } = await buyAsAthlete(stand);
    const subscription = await cleanupRaw.subscription.findFirstOrThrow({
      where: { userId: buyer.id },
    });
    const { currentPeriodEnd: periodEnd } = subscription;
    const facts = { accessEndsAt: periodEnd, isAccessOver: false };

    clock.advance(MS_PER_MINUTE);
    await prisma.$transaction((tx) =>
      oweEmail(tx, subscription, { kind: "CANCELED", periodEnd, facts }, clock.now()),
    );
    clock.advance(MS_PER_MINUTE);
    await askAgain(stand, purchase.id);

    expect(await owedKindsOf(buyer.id)).toEqual([
      { kind: "ACTIVE", outcome: "LAPSED" },
      { kind: "CANCELED", outcome: null },
      { kind: "ACTIVE", outcome: null },
    ]);
  });

  it("goes out as today's when an invitation has replaced its link", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { purchase } = await buyAsAthlete(stand);
    const coach = await createInvitingCoach(ids);

    await askAgain(stand, purchase.id);
    await iamInviteTokenApi.issue({ userId: stand.buyer.id, createdByAdminId: coach.id });

    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters.map(({ email }) => email.text)).toEqual([
      expect.stringContaining(TODAYS_BUTTON),
    ]);
    expect(letters[0]?.email.text).not.toMatch(LINK_IN_LETTER);
  });

  it("writes nothing when the letters of the day are used up", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, clock } = stand;
    const { purchase } = await buyAsAthlete(stand);

    await useUpLetters(buyer.id, clock.now());

    const links = await listLinksOf(buyer.id);
    const letters = await listEmailsOf(buyer.id);

    await expect(askAgain(stand, purchase.id)).rejects.toMatchObject({ statusCode: 429 });
    expect(await listLinksOf(buyer.id)).toEqual(links);
    expect(await listEmailsOf(buyer.id)).toEqual(letters);
  });
});
