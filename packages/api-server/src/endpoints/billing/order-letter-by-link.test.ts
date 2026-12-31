import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  createLink,
  createOrderStandWithoutPassword,
  deleteAccount,
  listLinksOf,
  listLiveLinksOf,
  type OrderStand,
  setPassword,
  useUpLetters,
} from "../../test/order-fixtures";
import { buyAsAthlete, linkIn, sendLetters, tellOrder } from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { type InvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY } from "../../test/purchase-stand";
import { iamInviteTokenApi } from "../iam/invite-token";

const LONG_AGO = new Date("2020-01-01T00:00:00.000Z");
const GONE = { kind: "refused", statusCode: 410, code: "GONE" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Bought = { stand: OrderStand; buyer: User; paid: InvoicedPurchase };

const buyLongBefore = async (): Promise<Bought> => {
  const stand = await createOrderStandWithoutPassword(ids);
  const paid = await buyAsAthlete(stand);

  stand.clock.advance(4 * MS_PER_DAY);

  return { stand, buyer: stand.buyer, paid };
};

const createExpiredLink = async (userId: string, createdByAdminId: string | null = null) =>
  (await createLink(userId, { createdAt: LONG_AGO, createdByAdminId })).plainToken;

const createReplacedLink = async (userId: string) =>
  (await createLink(userId, { createdAt: LONG_AGO, consumedAt: LONG_AGO })).plainToken;

const createCoachLink = async (userId: string) =>
  createExpiredLink(userId, (await createInvitingCoach(ids)).id);

const DEAD: [name: string, create: (userId: string) => Promise<string>][] = [
  ["an expired one", createExpiredLink],
  ["one that a newer letter replaced", createReplacedLink],
  ["an expired one of a coach", createCoachLink],
];

describe("a dead link of an athlete who paid and has no password", () => {
  it.each(DEAD)("brings the letter again: %s", async (_name, create) => {
    const { stand, buyer, paid } = await buyLongBefore();
    const plainToken = await create(buyer.id);

    await stand.orders.sendLetterByLink(plainToken);

    const letters = await sendLetters(stand, createFakeEmail());
    const again = letters.at(-1);

    expect(again).toMatchObject({
      to: { email: buyer.email },
      idempotencyKey: expect.stringContaining(`active:${paid.purchase.id}:again:`),
    });
    expect(await listLiveLinksOf(buyer.id)).toHaveLength(1);
    await expect(
      iamInviteTokenApi.validate(linkIn({ text: again?.email.text ?? "" })),
    ).resolves.toMatchObject({ email: buyer.email });
  });

  it("is about his newest payment that was not returned in full", async () => {
    const { stand, buyer, paid: older } = await buyLongBefore();
    const newest = await buyAsAthlete(stand);

    refundInvoice(newest.invoice, stand.clock.now());
    await tellOrder(stand, newest);
    await stand.orders.sendLetterByLink(await createReplacedLink(buyer.id));

    const keys = (await listEmailsOf(buyer.id)).map(({ eventKey }) => eventKey);

    expect(keys.filter((key) => key.includes(":again:"))).toEqual([
      expect.stringContaining(`active:${older.purchase.id}:again:`),
    ]);
  });

  it("is refused with 429 when three letters were sent in 24 hours", async () => {
    const { stand, buyer } = await buyLongBefore();
    const plainToken = await createReplacedLink(buyer.id);

    await useUpLetters(buyer.id, stand.clock.now());

    const links = await listLinksOf(buyer.id);

    expect(await outcomeOf(stand.orders.sendLetterByLink(plainToken))).toMatchObject({
      kind: "refused",
      statusCode: 429,
    });
    expect(await listLinksOf(buyer.id)).toEqual(links);
  });
});

const REFUSED: [name: string, spoil: (bought: Bought) => Promise<string>][] = [
  ["an unknown token", async () => "an-unknown-token"],
  [
    "an account with a password",
    async ({ buyer }) => {
      await setPassword(buyer.id);

      return createReplacedLink(buyer.id);
    },
  ],
  [
    "a deleted account",
    async ({ stand, buyer }) => {
      await deleteAccount(buyer, stand.clock.now());

      return createReplacedLink(buyer.id);
    },
  ],
  [
    "an account whose payment was returned in full",
    async ({ stand, buyer, paid }) => {
      refundInvoice(paid.invoice, stand.clock.now());
      await tellOrder(stand, paid);

      return createReplacedLink(buyer.id);
    },
  ],
  [
    "an account that never paid",
    async () => {
      const { buyer } = await createOrderStandWithoutPassword(ids);

      return createCoachLink(buyer.id);
    },
  ],
];

describe("a link that cannot bring a letter", () => {
  it("is refused with 410 and one text for every reason, and nothing is sent", async () => {
    const outcomes: Awaited<ReturnType<typeof outcomeOf>>[] = [];

    for (const [, spoil] of REFUSED) {
      const bought = await buyLongBefore();
      const plainToken = await spoil(bought);
      const letters = await listEmailsOf(bought.buyer.id);

      outcomes.push(await outcomeOf(bought.stand.orders.sendLetterByLink(plainToken)));
      expect(await listEmailsOf(bought.buyer.id)).toEqual(letters);
    }

    expect(outcomes[0]).toMatchObject(GONE);
    expect(outcomes).toEqual(REFUSED.map(() => outcomes[0]));
  });

  it("is a live one: it sends nothing and stays alive", async () => {
    const { stand, buyer } = await buyLongBefore();

    await cleanupRaw.userInviteToken.deleteMany({ where: { userId: buyer.id } });

    const { plainToken, link } = await createLink(buyer.id, { createdAt: stand.clock.now() });
    const letters = await listEmailsOf(buyer.id);

    expect(await outcomeOf(stand.orders.sendLetterByLink(plainToken))).toMatchObject(GONE);
    expect(await listEmailsOf(buyer.id)).toEqual(letters);
    expect(await listLinksOf(buyer.id)).toEqual([link]);
  });
});
