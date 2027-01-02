import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  createLink,
  createOrderStand,
  createOrderStandWithoutPassword,
  listLinksOf,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { buyAsStranger, type PaidOrder, requestOf } from "../../test/order-flows";
import { listOwedEmails } from "../../test/owed-email-reads";
import { MS_PER_HOUR } from "../../test/purchase-stand";
import { after, createRenewingSubscription } from "../../test/renewal-fixtures";

const SET_PASSWORD = { outcome: "SET_PASSWORD" };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type IssuedLink = { hoursAgo: number; isOfCoach?: boolean; isDead?: boolean };

const startAfterLinks = async (issued: IssuedLink[]) => {
  const stand = await createOrderStandWithoutPassword(ids);
  const { buyer, clock } = stand;
  const coach = await createInvitingCoach(ids);

  await createRenewingSubscription(stand, { form: "running" });

  for (const { hoursAgo, isOfCoach = false, isDead = false } of issued) {
    await createLink(buyer.id, {
      createdAt: after(clock.now(), -hoursAgo * MS_PER_HOUR),
      createdByAdminId: isOfCoach ? coach.id : null,
      consumedAt: isDead ? clock.now() : null,
    });
  }

  const linksBefore = await listLinksOf(buyer.id);
  const answer = await stand.orders.start(requestOf(stand, { email: buyer.email }));

  return {
    answer,
    linksBefore,
    linksAfter: await listLinksOf(buyer.id),
    letters: await listOwedEmails(buyer.id),
  };
};

const FEWER_THAN_TWO: [name: string, issued: IssuedLink[]][] = [
  ["one of a payment", [{ hoursAgo: 1 }]],
  ["one of a coach", [{ hoursAgo: 1, isOfCoach: true }]],
  ["one, and two that are older than 24 hours", [25, 26, 1].map((hoursAgo) => ({ hoursAgo }))],
];

const TWO: [name: string, issued: IssuedLink[]][] = [
  ["of payments", [{ hoursAgo: 23 }, { hoursAgo: 1 }]],
  ["of a coach", [2, 1].map((hoursAgo) => ({ hoursAgo, isOfCoach: true }))],
  ["that are dead", [2, 1].map((hoursAgo) => ({ hoursAgo, isDead: true }))],
];

describe("a start that answers to set the password", () => {
  it.each(FEWER_THAN_TWO)("brings a letter when the account got %s", async (_name, issued) => {
    const { answer, linksBefore, linksAfter, letters } = await startAfterLinks(issued);

    expect(answer).toEqual(SET_PASSWORD);
    expect(letters).toMatchObject([{ kind: "ACTIVE" }]);
    expect(linksAfter).toHaveLength(linksBefore.length + 1);
  });

  it.each(TWO)(
    "answers the same and brings none after two links in 24 hours %s",
    async (_name, issued) => {
      const { answer, linksBefore, linksAfter, letters } = await startAfterLinks(issued);

      expect(answer).toEqual(SET_PASSWORD);
      expect(letters).toEqual([]);
      expect(linksAfter).toEqual(linksBefore);
    },
  );
});

type LastLetter = [name: string, ask: (stand: OrderStand, paid: PaidOrder) => Promise<unknown>];

const LAST_LETTER: LastLetter[] = [
  [
    "the repair",
    async (stand, { secret }) => {
      const email = newEmail();

      expect(await stand.orders.fixEmail({ secret, email })).toEqual({ outcome: "FIXED", email });
    },
  ],
  [
    "the letter of the return page",
    async (stand, { secret }) => {
      expect(await stand.orders.sendLetter(secret)).toEqual({ outcome: "SENT" });
    },
  ],
];

describe("a buyer who starts again and again with the address he has bought by", () => {
  it.each(LAST_LETTER)("leaves the last letter of the day to %s", async (_name, ask) => {
    const stand = await createOrderStand(ids);
    const paid = await buyAsStranger(stand, { autoRenew: true });

    for (let attempt = 0; attempt < 5; attempt++) {
      expect(await stand.orders.start(requestOf(stand, { email: paid.email }))).toEqual(
        SET_PASSWORD,
      );
    }

    expect(await listLinksOf(paid.account.id)).toHaveLength(2);
    await ask(stand, paid);
    expect(await listLinksOf(paid.account.id)).toHaveLength(3);
  });
});
