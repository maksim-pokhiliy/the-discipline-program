import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { BadGatewayError, TimeoutError } from "@repo/errors";
import { logger } from "@repo/shared";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { createGate, outcomeOf } from "../../test/concurrency";
import {
  createPurchaseStand,
  MS_PER_SECOND,
  openPage,
  type PurchaseStand,
} from "../../test/purchase-stand";

const CLAIM_MS = 30 * MS_PER_SECOND;
const PAGE_HOST = "pay.monobank.test";
const LEVELS = ["info", "warn", "error", "debug"] as const;

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand, autoRenew = false) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew }));

const readLinesOf = async (run: () => Promise<unknown>): Promise<string[]> => {
  const lines: string[] = [];

  for (const level of LEVELS) {
    vi.spyOn(logger, level).mockImplementation((message, data) => {
      lines.push(JSON.stringify({ level, message, data }));
    });
  }

  await run();

  return lines;
};

const openOnePage = async (stand: PurchaseStand): Promise<void> => {
  await openPage(stand);
};

const failToRemove = async (stand: PurchaseStand): Promise<void> => {
  await openPage(stand);
  stand.payment.hooks.onRemove = async () => {
    throw new BadGatewayError("monobank failed the request");
  };
  await start(stand, true);
};

const loseTheAnswer = async (stand: PurchaseStand): Promise<void> => {
  stand.payment.hooks.beforeCreate = async () => {
    throw new TimeoutError("monobank did not answer in time");
  };
  await start(stand);
};

const answerTooLate = async (stand: PurchaseStand): Promise<void> => {
  const gate = createGate();

  stand.payment.hooks.beforeCreate = async (_input, index) => {
    if (index === 0) {
      await gate.pass();
    }
  };

  const late = start(stand);

  try {
    await Promise.race([gate.reached, late]);
    stand.clock.advance(CLAIM_MS);
    await start(stand);
  } finally {
    gate.open();
  }

  await late;
};

const SCENES: [name: string, level: string, play: (stand: PurchaseStand) => Promise<void>][] = [
  ["a page is opened", "info", openOnePage],
  ["an earlier invoice is not removed", "warn", failToRemove],
  ["the outcome of the creation is unknown", "warn", loseTheAnswer],
  ["an answer comes after its claim was taken over", "warn", answerTooLate],
];

describe("what a purchase logs", () => {
  it.each(SCENES)("tells that %s and never the page's address", async (_name, level, play) => {
    const stand = await createPurchaseStand(ids);
    const lines = await readLinesOf(() => play(stand));

    expect(lines.filter((line) => line.includes(`"level":"${level}"`))).not.toEqual([]);
    expect(lines.filter((line) => line.includes(PAGE_HOST))).toEqual([]);
  });
});
