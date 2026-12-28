import { afterAll, describe, expect, it } from "vitest";

import {
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";
import { BadGatewayError } from "@repo/errors";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestPrice,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import {
  answersOf,
  createBarrier,
  createGate,
  type Outcome,
  outcomeOf,
  refusalCodesOf,
  untilSettled,
} from "../../test/concurrency";
import { payablePagesHandedOut } from "../../test/fake-payment";
import {
  createPurchaseStand,
  MS_PER_SECOND,
  openPage,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  createPlanOnSale,
  createProductOnSale,
  listPurchases,
  type ProductOnSale,
} from "../../test/storefront-fixtures";

const PARALLEL_REQUESTS = 10;
const CLAIM_MS = 30 * MS_PER_SECOND;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const oneForm = ({ price }: ProductOnSale): StartPurchaseRequest => ({
  priceId: price.id,
  autoRenew: false,
});

const startAll = (
  { api, buyer }: PurchaseStand,
  requests: StartPurchaseRequest[],
): Promise<Outcome<StartPurchaseResponse>>[] =>
  requests.map((request) => outcomeOf(api.start(buyer.id, request)));

const startWhileTheFirstIsAtMonobank = async (
  stand: PurchaseStand,
  requests: StartPurchaseRequest[],
): Promise<Outcome<StartPurchaseResponse>[]> => {
  const gate = createGate();
  const heldIndex = stand.payment.countCalls("createPurchase");

  stand.payment.hooks.beforeCreate = async (_input, index) => {
    if (index === heldIndex) {
      await gate.pass();
    }
  };

  const starting = startAll(stand, requests);

  try {
    await untilSettled(starting, requests.length - 1);
  } finally {
    gate.open();
  }

  return Promise.all(starting);
};

const repeated = (requests: StartPurchaseRequest[]): StartPurchaseRequest[] =>
  Array.from({ length: PARALLEL_REQUESTS }, (_item, index) => {
    const request = requests[index % requests.length];

    if (request === undefined) {
      throw new Error("no request to repeat");
    }

    return request;
  });

const inProgress = (count: number): string[] =>
  Array.from({ length: count }, () => "PURCHASE_IN_PROGRESS");

type Mix = { onSale: ProductOnSale; requests: StartPurchaseRequest[] };

const mixFormsAndPrices = async (): Promise<Mix> => {
  const onSale = await createProductOnSale(ids);
  const otherPrice = await createTestPrice(onSale.product.id, { amountCents: 330_000 });

  return {
    onSale,
    requests: [onSale.price.id, otherPrice.id].flatMap((priceId) =>
      [true, false].map((autoRenew) => ({ priceId, autoRenew })),
    ),
  };
};

const mixProductsThatShareAPlan = async (): Promise<Mix> => {
  const shared = await createPlanOnSale(ids);
  const onSale = await createProductOnSale(ids, {
    plans: [shared, await createPlanOnSale(ids)],
  });
  const overlapping = await createProductOnSale(ids, {
    plans: [shared, await createPlanOnSale(ids)],
  });

  return { onSale, requests: [oneForm(onSale), oneForm(overlapping)] };
};

const MIXES: [name: string, createMix: () => Promise<Mix>][] = [
  ["mix the forms and two prices of a product", mixFormsAndPrices],
  ["mix two products that share a plan", mixProductsThatShareAPlan],
];

describe("ten equal requests at once", () => {
  it("open one invoice, and the other nine are told that the page is being prepared", async () => {
    const stand = await createPurchaseStand(ids);
    const outcomes = await startWhileTheFirstIsAtMonobank(stand, repeated([oneForm(stand.onSale)]));

    expect(stand.payment.countCalls("createPurchase")).toBe(1);
    expect(answersOf(outcomes).map(({ pageUrl }) => pageUrl)).toEqual([
      stand.payment.invoices[0]?.pageUrl,
    ]);
    expect(refusalCodesOf(outcomes)).toEqual(inProgress(PARALLEL_REQUESTS - 1));
    expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
  });

  it("open one invoice whenever each of them comes, and hand out one address", async () => {
    const stand = await createPurchaseStand(ids);
    const outcomes = await Promise.all(startAll(stand, repeated([oneForm(stand.onSale)])));
    const pages = new Set(answersOf(outcomes).map(({ pageUrl }) => pageUrl));
    const refusals = refusalCodesOf(outcomes);

    expect(stand.payment.countCalls("createPurchase")).toBe(1);
    expect([...pages]).toEqual([stand.payment.invoices[0]?.pageUrl]);
    expect(refusals).toEqual(inProgress(refusals.length));
  });

  it("all get the page that is already open", async () => {
    const stand = await createPurchaseStand(ids);
    const { answer } = await openPage(stand);
    const outcomes = await Promise.all(startAll(stand, repeated([oneForm(stand.onSale)])));

    expect(answersOf(outcomes)).toEqual(Array.from({ length: PARALLEL_REQUESTS }, () => answer));
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
  });
});

describe("ten requests at once that", () => {
  it.each(MIXES)(
    "%s leave one payable page while the first is at Monobank",
    async (_name, createMix) => {
      const { onSale, requests } = await createMix();
      const stand = await createPurchaseStand(ids, onSale);
      const outcomes = await startWhileTheFirstIsAtMonobank(stand, repeated(requests));

      expect(refusalCodesOf(outcomes)).toEqual(inProgress(PARALLEL_REQUESTS - 1));
      expect(payablePagesHandedOut(stand.payment, answersOf(outcomes))).toHaveLength(1);
      expect(stand.payment.countCalls("createPurchase")).toBe(1);
    },
  );

  it.each(MIXES)("%s leave at most one payable page over an open one", async (_name, createMix) => {
    const { onSale, requests } = await createMix();
    const stand = await createPurchaseStand(ids, onSale);
    const { answer } = await openPage(stand);

    stand.payment.hooks.beforeFetch = createBarrier(2);

    const outcomes = await Promise.all(startAll(stand, repeated(requests)));
    const answers = [answer, ...answersOf(outcomes)];
    const refusals = refusalCodesOf(outcomes);

    expect(payablePagesHandedOut(stand.payment, answers).length).toBeLessThanOrEqual(1);
    expect(refusals).toEqual(inProgress(refusals.length));
  });
});

describe("two different requests that retire the same open page at once", () => {
  it("open one page between them", async () => {
    const { onSale, requests } = await mixFormsAndPrices();
    const stand = await createPurchaseStand(ids, onSale);
    const { answer, purchase } = await openPage(stand);
    const different = requests.filter(({ priceId }) => priceId !== onSale.price.id);

    stand.payment.hooks.beforeFetch = createBarrier(different.length);

    const outcomes = await startWhileTheFirstIsAtMonobank(stand, different);
    const answers = [answer, ...answersOf(outcomes)];

    expect(different).toHaveLength(2);
    expect(refusalCodesOf(outcomes)).toEqual(inProgress(1));
    expect(payablePagesHandedOut(stand.payment, answers)).toEqual([
      stand.payment.invoices.at(-1)?.pageUrl,
    ]);
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { id: purchase.id, stage: "CLOSED" },
      { stage: "OPEN" },
    ]);
  });
});

describe("two products that share no plan, bought at once", () => {
  it("get an invoice each, and neither waits for the other", async () => {
    const stand = await createPurchaseStand(ids);
    const other = await createProductOnSale(ids);

    stand.payment.hooks.beforeCreate = createBarrier(2);

    const outcomes = await Promise.all(startAll(stand, [oneForm(stand.onSale), oneForm(other)]));

    expect(refusalCodesOf(outcomes)).toEqual([]);
    expect(payablePagesHandedOut(stand.payment, answersOf(outcomes))).toHaveLength(2);
  });
});

describe("a request while the first is held at Monobank", () => {
  it("is refused at once, and another athlete buys meanwhile", async () => {
    const stand = await createPurchaseStand(ids);
    const { api, payment, buyer, onSale } = stand;
    const otherBuyer = await createTrackedBuyer(ids);
    const gate = createGate();

    payment.hooks.beforeCreate = async (_input, index) => {
      if (index === 0) {
        await gate.pass();
      }
    };

    const first = outcomeOf(api.start(buyer.id, oneForm(onSale)));

    await Promise.race([gate.reached, first]);

    expect(await outcomeOf(api.start(buyer.id, oneForm(onSale)))).toMatchObject({
      kind: "refused",
      code: "PURCHASE_IN_PROGRESS",
      statusCode: 409,
    });
    expect(payment.countCalls("createPurchase")).toBe(1);
    expect(await outcomeOf(api.start(otherBuyer.id, oneForm(onSale)))).toMatchObject({
      kind: "answered",
      answer: { pageUrl: payment.invoices[0]?.pageUrl },
    });

    gate.open();

    const [own] = answersOf([await first]);

    expect(own?.pageUrl).toBe(payment.invoices[1]?.pageUrl);
  });
});

describe("an answer that comes after its claim was taken over", () => {
  it.each([
    ["its invoice is removed", undefined],
    [
      "nothing changes when the removal fails",
      async () => {
        throw new BadGatewayError("monobank failed the request");
      },
    ],
  ])("never hands its address out, and %s", async (_name, onRemove) => {
    const stand = await createPurchaseStand(ids);
    const { api, payment, clock, buyer, onSale } = stand;
    const gate = createGate();

    payment.hooks.onRemove = onRemove;
    payment.hooks.beforeCreate = async (_input, index) => {
      if (index === 0) {
        await gate.pass();
      }
    };

    const first = outcomeOf(api.start(buyer.id, oneForm(onSale)));

    await Promise.race([gate.reached, first]);
    clock.advance(CLAIM_MS);

    expect(await outcomeOf(api.start(buyer.id, oneForm(onSale)))).toMatchObject({
      kind: "answered",
      answer: { pageUrl: payment.invoices[0]?.pageUrl },
    });

    const [late, newer] = await listPurchases(buyer.id);

    gate.open();

    const outcome = await first;
    const lateInvoice = payment.invoiceFor(late?.id ?? "");

    expect(outcome).toMatchObject({ kind: "refused", code: "PURCHASE_IN_PROGRESS" });
    expect(JSON.stringify(outcome)).not.toContain(lateInvoice.pageUrl);
    expect(payment.calls).toContainEqual({
      method: "removePurchase",
      subject: lateInvoice.providerRef,
    });
    expect(lateInvoice.status).toBe(onRemove === undefined ? "EXPIRED" : "AWAITING_PAYMENT");
    expect(newer).toMatchObject({ stage: "OPEN" });
    expect(await listPurchases(buyer.id)).toEqual([
      expect.objectContaining({ id: late?.id, stage: "UNCONFIRMED", providerRef: null }),
      newer,
    ]);
  });
});
