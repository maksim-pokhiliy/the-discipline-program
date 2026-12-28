import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { AppError, TimeoutError } from "@repo/errors";

import type { SignedWebhook } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listCoachesOf,
  listEventsOf,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { type RefusedErrorCode, refuseWrites } from "../../test/refused-writes";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

type Scene = { stand: PurchaseStand; paid: InvoicedPurchase; message: SignedWebhook };

const createScene = async (): Promise<Scene> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand);

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, paid, message: stand.payment.tell(paid.invoice) };
};

const isServerError = (error: unknown): boolean =>
  !(error instanceof AppError) || error.statusCode >= 500;

const receiveWhileRefused = async (
  { stand, message }: Scene,
  table: "app_transactions" | "lms_plan_enrollments",
  column: "userId" | "athleteId",
  errorCode?: RefusedErrorCode,
): Promise<void> => {
  const refusal = await refuseWrites({ table, column, value: stand.buyer.id, errorCode });

  try {
    await expect(stand.webhook.receive(message)).rejects.toSatisfy(isServerError);
    expect(await refusal.countRefused()).toBeGreaterThan(0);
  } finally {
    await refusal.allow();
  }
};

const expectNoMoney = async ({ buyer, onSale }: PurchaseStand): Promise<void> => {
  expect(await listTransactions(buyer.id)).toEqual([]);
  expect(await readSubscriptionTo(buyer.id, onSale)).toBeNull();
};

const expectUnfinished = async ({ paid }: Scene): Promise<void> => {
  expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
    { processedAt: null, error: expect.any(String) },
  ]);
};

const expectAllGranted = async ({ stand, paid }: Scene): Promise<void> => {
  const { buyer, onSale } = stand;

  expect(await listTransactions(buyer.id)).toHaveLength(1);
  expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
    status: "ACTIVE",
    currentPeriodEnd: PAID_PERIOD_END,
  });
  expect(await listLiveEnrollments(buyer.id)).toHaveLength(1);
  expect(await listCoachesOf(buyer.id)).toHaveLength(1);
  expect(await readPurchase(paid.purchase.id)).toMatchObject({ deliveredAt: expect.any(Date) });
  expect(await listEventsOf(ids, paid.invoice)).toMatchObject([{ processedAt: expect.any(Date) }]);
};

describe("a message whose program could not be delivered", () => {
  it("keeps the money and stays unfinished", async () => {
    const scene = await createScene();
    const { buyer, onSale } = scene.stand;

    await receiveWhileRefused(scene, "lms_plan_enrollments", "athleteId");

    expect(await listTransactions(buyer.id)).toHaveLength(1);
    expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_PERIOD_END,
    });
    expect(await listLiveEnrollments(buyer.id)).toEqual([]);
    expect(await readPurchase(scene.paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: null,
    });
    await expectUnfinished(scene);
  });

  it("is finished by its second delivery", async () => {
    const scene = await createScene();

    await receiveWhileRefused(scene, "lms_plan_enrollments", "athleteId");
    await scene.stand.webhook.receive(scene.message);

    await expectAllGranted(scene);
  });
});

describe("a message whose payment could not be written down", () => {
  it("leaves no money and stays unfinished", async () => {
    const scene = await createScene();

    await receiveWhileRefused(scene, "app_transactions", "userId");

    await expectNoMoney(scene.stand);
    await expectUnfinished(scene);
  });

  it("is finished by its second delivery", async () => {
    const scene = await createScene();

    await receiveWhileRefused(scene, "app_transactions", "userId");
    await scene.stand.webhook.receive(scene.message);

    await expectAllGranted(scene);
  });
});

describe("a message whose work meets a conflict in the database", () => {
  it.each([
    ["the payment", "app_transactions", "userId"],
    ["the program", "lms_plan_enrollments", "athleteId"],
  ] as const)(
    "of %s is answered as a server error and stays unfinished",
    async (_name, table, column) => {
      const scene = await createScene();

      await receiveWhileRefused(scene, table, column, "unique_violation");
      await expectUnfinished(scene);
    },
  );
});

const failTheFirstRead = ({ stand }: Scene): void => {
  stand.payment.hooks.beforeFetch = async (_invoice, index) => {
    if (index === 0) {
      throw new TimeoutError("monobank did not answer in time");
    }
  };
};

describe("a message whose invoice could not be read", () => {
  it("answers that error, leaves no money and stays unfinished", async () => {
    const scene = await createScene();

    failTheFirstRead(scene);

    expect(await outcomeOf(scene.stand.webhook.receive(scene.message))).toMatchObject({
      kind: "refused",
      code: "TIMEOUT",
      statusCode: 504,
    });
    await expectNoMoney(scene.stand);
    expect(await listEventsOf(ids, scene.paid.invoice)).toMatchObject([
      { processedAt: null, error: "TIMEOUT" },
    ]);
  });

  it("is finished by its second delivery", async () => {
    const scene = await createScene();

    failTheFirstRead(scene);

    expect(await outcomeOf(scene.stand.webhook.receive(scene.message))).toMatchObject({
      code: "TIMEOUT",
    });

    await scene.stand.webhook.receive(scene.message);

    await expectAllGranted(scene);
  });
});

describe("a failure after the message was stored", () => {
  const FAILURES: [name: string, fail: (scene: Scene) => Promise<void>][] = [
    [
      "the status read",
      async (scene) => {
        failTheFirstRead(scene);
        await expect(scene.stand.webhook.receive(scene.message)).rejects.toThrow();
      },
    ],
    ["the payment", (scene) => receiveWhileRefused(scene, "app_transactions", "userId")],
    ["the program", (scene) => receiveWhileRefused(scene, "lms_plan_enrollments", "athleteId")],
  ];

  it.each(FAILURES)("of %s is reported once with the ids", async (_name, fail) => {
    const scene = await createScene();
    const { reports, linesOf } = observeBilling();

    await fail(scene);

    const [event] = await listEventsOf(ids, scene.paid.invoice);

    expect(linesOf("billing.webhook.failed")).toHaveLength(1);
    expect(reports).toHaveLength(1);

    for (const told of [linesOf("billing.webhook.failed"), reports]) {
      expect(textOf(told)).toContain(`eventId: '${event?.id}'`);
      expect(textOf(told)).toContain(`purchaseId: '${scene.paid.purchase.id}'`);
    }
  });

  it("does not reopen a message that another delivery finished meanwhile", async () => {
    const scene = await createScene();
    const { stand, paid, message } = scene;

    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === 0) {
        await stand.webhook.receive(message);

        throw new TimeoutError("monobank did not answer in time");
      }
    };

    await Promise.allSettled([stand.webhook.receive(message)]);
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
    await expectAllGranted(scene);
  });
});
