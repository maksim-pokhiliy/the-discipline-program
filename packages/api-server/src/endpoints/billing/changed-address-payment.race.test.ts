import { ActionItemSeverity, ActionItemType, type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createCoachOf,
  pictureOf,
  readUser,
  TIMED_OUT,
} from "../../test/changed-address";
import { holdTransaction } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  asAdminClient,
  holdLinksOf,
  holdPerson,
  pause,
  raceBehind,
  startAndWait,
} from "../../test/lock-queue";
import {
  cleanupOrderFixtures,
  createOrderStand,
  createOrderStandWithoutPassword,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { payPage, sendLetters, tellOrder } from "../../test/order-flows";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
} from "../../test/payment-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const LINKS_HELD_MS = 550;
const DEADLOCK_TIMEOUT_MS = 1_000;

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

type Paying = { stand: OrderStand; buyer: User; admin: User; paid: InvoicedPurchase; to: string };

const payWith = async (stand: OrderStand): Promise<Paying> => {
  const paid = await createInvoicedPurchase(stand);

  payPage(stand, paid);

  return { stand, buyer: stand.buyer, admin: await createAdminOf(ids), paid, to: newEmail() };
};

const payWithoutPassword = async (): Promise<Paying> =>
  payWith(await createOrderStandWithoutPassword(ids));

const payWithPassword = async (): Promise<Paying> => payWith(await createOrderStand(ids));

const holdPurchase = ({ paid }: Paying) =>
  holdTransaction(
    (tx) =>
      tx.$executeRaw`SELECT 1 FROM app_purchases WHERE id = ${paid.purchase.id} FOR NO KEY UPDATE`,
  );

const change = ({ admin, buyer, to }: Paying) => changeUser(admin.id, buyer.id, { email: to });

const readPayment = async ({ buyer, paid }: Paying) => ({
  payments: (await listTransactions(buyer.id)).map(({ providerTxId, status }) => ({
    providerTxId,
    status,
  })),
  stage: (await cleanupRaw.purchase.findUniqueOrThrow({ where: { id: paid.purchase.id } })).stage,
  errors: logged.lines.filter(({ level }) => level === "error"),
});

const recordedOnce = ({ paid }: Paying) => ({
  payments: [{ providerTxId: paid.invoice.providerRef, status: "SUCCEEDED" }],
  stage: "PAID",
  errors: [],
});

const RECORDED = { kind: "answered", answer: undefined };

describe("a change of the address beside a payment of the same person", () => {
  it("gives way when the payment began to wait for the links first, and the payment is recorded", async () => {
    const paying = await payWithoutPassword();
    const before = await pictureOf(paying.buyer.id);
    const held = await holdLinksOf(paying.buyer.id);
    const changing = await startAndWait(() => change(paying));
    const waitedSince = Date.now();
    const recording = await startAndWait(() => tellOrder(paying.stand, paying.paid));

    await pause(Math.max(0, LINKS_HELD_MS - (Date.now() - waitedSince)));
    await held.commit();

    const [changed, recorded] = [await changing.end(), await recording.end()];

    expect({ changed, recorded }).toMatchObject({ changed: TIMED_OUT, recorded: RECORDED });
    expect(await readPayment(paying)).toEqual(recordedOnce(paying));

    const { user } = await pictureOf(paying.buyer.id);

    expect(user).toMatchObject({
      email: before.user.email,
      tokenVersion: before.user.tokenVersion,
    });
    expect(mail.take()).toEqual([]);
  });

  it("gives way when it began to wait for the person first, and the payment is recorded", async () => {
    const paying = await payWithoutPassword();
    const held = await holdPurchase(paying);
    const [recorded, changed] = await raceBehind(held, [
      () => tellOrder(paying.stand, paying.paid),
      () => change(paying),
    ]);

    expect({ changed, recorded }).toMatchObject({ changed: TIMED_OUT, recorded: RECORDED });
    expect(await readPayment(paying)).toEqual(recordedOnce(paying));
    expect(await readUser(paying.buyer.id)).toMatchObject({ email: paying.buyer.email });
    expect(mail.take()).toEqual([]);
  });

  it("is made by the repeat of the admin's client once the payment is recorded", async () => {
    const paying = await payWithoutPassword();
    const held = await holdPurchase(paying);
    const [recorded, changed] = await raceBehind(held, [
      () => tellOrder(paying.stand, paying.paid),
      () => asAdminClient(() => change(paying)),
    ]);

    expect({ changed, recorded }).toMatchObject({
      changed: changedTo(paying.to),
      recorded: RECORDED,
    });
    expect(await readPayment(paying)).toEqual(recordedOnce(paying));
    expect(mail.take().map(({ to }) => to)).toEqual([{ email: paying.to }]);
  });

  it("is made at once when the payment ends within the budget", async () => {
    const paying = await payWithPassword();
    const held = await holdPurchase(paying);
    const [recorded, changed] = await raceBehind(held, [
      () => tellOrder(paying.stand, paying.paid),
      () => change(paying),
    ]);

    expect({ changed, recorded }).toMatchObject({
      changed: changedTo(paying.to),
      recorded: RECORDED,
    });
    expect(await readPayment(paying)).toEqual(recordedOnce(paying));
    expect(await readUser(paying.buyer.id)).toMatchObject({ email: paying.to });
  });

  it("is over first: the payment is recorded after it and its letter goes to the new address", async () => {
    const paying = await payWithoutPassword();
    const held = await holdPerson(paying.admin.id);
    const [changed, recorded] = await raceBehind(held, [
      () => change(paying),
      () => tellOrder(paying.stand, paying.paid),
    ]);

    expect({ changed, recorded }).toMatchObject({
      changed: changedTo(paying.to),
      recorded: RECORDED,
    });
    expect(await readPayment(paying)).toEqual(recordedOnce(paying));

    const letters = await sendLetters(paying.stand, createFakeEmail());

    expect(letters.map(({ to }) => to)).toEqual([{ email: paying.to }]);
  });
});

const writeItemAbout = async ({ buyer }: Paying) => {
  const { coachId } = await createCoachOf(ids);

  return holdTransaction((tx) =>
    tx.coachActionItem.create({
      data: {
        coachId,
        athleteId: buyer.id,
        type: ActionItemType.HEALTH_REPORT,
        severity: ActionItemSeverity.INFO,
        message: "Synthetic item",
      },
    }),
  );
};

const HELD_ON = [
  { what: "the address", rest: {} },
  { what: "the address and the role", rest: { role: UserRole.COACH } },
].flatMap((asked) => [450, 550, 650].map((heldMs) => ({ ...asked, heldMs })));

describe("a change of the address beside a payment and a third who shares the person's row", () => {
  it.each(HELD_ON)(
    "is over within a second and the payment is recorded: $what, the third stays $heldMs ms",
    async ({ rest, heldMs }) => {
      const paying = await payWithoutPassword();
      const { admin, buyer, to } = paying;
      const third = await writeItemAbout(paying);
      const since = Date.now();
      const changing = await startAndWait(() =>
        changeUser(admin.id, buyer.id, { email: to, ...rest }),
      );
      const changeEnded = changing.settled.then(() => Date.now() - since);
      const recording = await startAndWait(() => tellOrder(paying.stand, paying.paid));

      await pause(heldMs);
      await third.commit();

      const tookMs = await changeEnded;

      await recording.settled;

      const [recorded, changed] = [await recording.end(), await changing.end()];
      const isGranted = changed.kind === "answered";

      expect(recorded).toEqual(RECORDED);
      expect(await readPayment(paying)).toEqual(recordedOnce(paying));
      expect(changed).toMatchObject(isGranted ? changedTo(to) : TIMED_OUT);
      expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
      expect(await readUser(buyer.id)).toMatchObject(
        isGranted ? { email: to, ...rest } : { email: buyer.email, role: buyer.role },
      );
    },
  );
});
