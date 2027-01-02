import {
  type BillingEmail,
  type BillingEmailKind,
  type Prisma,
  type Subscription,
  type User,
} from "@prisma/client";

import { prisma } from "../db/client";
import { encryptCardToken } from "../endpoints/billing/card-token-cipher";
import { sendOwedEmails } from "../endpoints/billing/email-sending";
import { passwordReminderFactsSchema } from "../endpoints/billing/owed-email-facts";
import { oweLetterWithLinkInTx } from "../endpoints/billing/password-link";
import { type ListResult } from "../endpoints/billing/reconciliation";
import { MS_PER_DAY } from "../utils/date-helpers";
import { toInputJson } from "../utils/to-input-json";

import {
  type BillingFixtureIds,
  createTrackedBuyer,
  createTrackedBuyerWithoutPassword,
} from "./billing-helpers";
import { type Clock } from "./concurrency";
import { type FakeEmail } from "./fake-email";
import { cleanupRaw } from "./helpers";
import { CARD_TOKEN } from "./payment-fixtures";
import { PURCHASE_NOW } from "./purchase-stand";
import { after } from "./renewal-fixtures";
import {
  createPaidSubscription,
  createProductOnSale,
  type ProductOnSale,
} from "./storefront-fixtures";

const FOUR_WEEKS_MS = 28 * MS_PER_DAY;
const LIST_LIMIT = 100;
const LIST_MS = 60_000;

export const PERIOD_ENDS_AT = after(PURCHASE_NOW, FOUR_WEEKS_MS);
export const GRACE_ENDS_AT = after(PURCHASE_NOW, 2 * MS_PER_DAY);
export const REPEAT_AT = after(PURCHASE_NOW, MS_PER_DAY);
export const SOON_ENDS_AT = after(PURCHASE_NOW, 2 * MS_PER_DAY);
export const THREE_DAYS_ON = after(PURCHASE_NOW, 3 * MS_PER_DAY);

const CARDLESS_STATUSES = new Set<unknown>(["CANCELED", "EXPIRED"]);

type SubscriptionOverrides = Parameters<typeof createPaidSubscription>[2];

type OwedForm = {
  row: SubscriptionOverrides;
  facts: Record<string, unknown>;
  lapsesAt: Date;
  toKey: (subscription: Subscription) => string;
};

const PAID_FACTS = {
  amountCents: 120_000,
  currency: "UAH",
  accessEndsAt: PERIOD_ENDS_AT,
  nextChargeAt: PERIOD_ENDS_AT,
  isCanceled: false,
};

const RENEWING_ROW: SubscriptionOverrides = {
  autoRenew: true,
  currentPeriodStart: PURCHASE_NOW,
  currentPeriodEnd: PERIOD_ENDS_AT,
};

const GRACE_ROW: SubscriptionOverrides = {
  ...RENEWING_ROW,
  status: "PAST_DUE",
  currentPeriodStart: after(PURCHASE_NOW, -FOUR_WEEKS_MS),
  currentPeriodEnd: PURCHASE_NOW,
  graceEndsAt: GRACE_ENDS_AT,
  nextChargeAt: REPEAT_AT,
};

const keyOfPurchase = (word: string) => (): string => `${word}:test-${crypto.randomUUID()}`;

const keyOfGrace =
  (word: string) =>
  ({ id, graceEndsAt }: Subscription): string =>
    `${word}:${id}:${graceEndsAt?.toISOString() ?? ""}`;

const keyOfPeriod =
  (word: string) =>
  ({ id, currentPeriodEnd }: Subscription): string =>
    `${word}:${id}:${currentPeriodEnd.toISOString()}`;

export const OWED_FORMS: Record<BillingEmailKind, OwedForm> = {
  ACTIVE: {
    row: RENEWING_ROW,
    facts: PAID_FACTS,
    lapsesAt: THREE_DAYS_ON,
    toKey: keyOfPurchase("active"),
  },
  RENEWED: {
    row: RENEWING_ROW,
    facts: PAID_FACTS,
    lapsesAt: THREE_DAYS_ON,
    toKey: keyOfPurchase("renewed"),
  },
  CHARGE_FAILED: {
    row: GRACE_ROW,
    facts: { graceEndsAt: GRACE_ENDS_AT, repeatAt: REPEAT_AT, hasCard: true },
    lapsesAt: REPEAT_AT,
    toKey: keyOfGrace("charge-failed"),
  },
  LAST_DAY: {
    row: GRACE_ROW,
    facts: { graceEndsAt: GRACE_ENDS_AT, hasCard: true, hasRetryLeft: true },
    lapsesAt: GRACE_ENDS_AT,
    toKey: keyOfGrace("last-day"),
  },
  CLOSED: {
    row: {
      ...GRACE_ROW,
      status: "EXPIRED",
      currentPeriodEnd: after(PURCHASE_NOW, -2 * MS_PER_DAY),
      graceEndsAt: PURCHASE_NOW,
      endedAt: PURCHASE_NOW,
      nextChargeAt: null,
    },
    facts: { graceEndsAt: PURCHASE_NOW, canBuyAgain: true },
    lapsesAt: THREE_DAYS_ON,
    toKey: keyOfGrace("closed"),
  },
  CANCELED: {
    row: { ...RENEWING_ROW, status: "CANCELED", canceledAt: PURCHASE_NOW },
    facts: { accessEndsAt: PERIOD_ENDS_AT, isAccessOver: false },
    lapsesAt: THREE_DAYS_ON,
    toKey: keyOfPeriod("canceled"),
  },
  ENDS_SOON: {
    row: { ...RENEWING_ROW, autoRenew: false, currentPeriodEnd: SOON_ENDS_AT },
    facts: { accessEndsAt: SOON_ENDS_AT, canBuyAgain: true },
    lapsesAt: SOON_ENDS_AT,
    toKey: keyOfPeriod("ends-soon"),
  },
  PROGRAM_CLOSED: {
    row: { ...RENEWING_ROW, autoRenew: false, currentPeriodEnd: SOON_ENDS_AT },
    facts: { accessEndsAt: SOON_ENDS_AT, isInGrace: false, isAccessOver: false },
    lapsesAt: THREE_DAYS_ON,
    toKey: keyOfPeriod("program-closed"),
  },
  NO_PASSWORD: {
    row: {
      ...RENEWING_ROW,
      autoRenew: false,
      status: "EXPIRED",
      currentPeriodStart: after(PURCHASE_NOW, -FOUR_WEEKS_MS),
      currentPeriodEnd: PURCHASE_NOW,
      endedAt: PURCHASE_NOW,
    },
    facts: {
      accessEndsAt: PURCHASE_NOW,
      isInGrace: false,
      isAccessOver: true,
      canBuyAgain: true,
    },
    lapsesAt: THREE_DAYS_ON,
    toKey: keyOfPeriod("no-password"),
  },
  PASSWORD_REMINDER: {
    row: { ...RENEWING_ROW, currentPeriodEnd: SOON_ENDS_AT },
    facts: { accessEndsAt: SOON_ENDS_AT },
    lapsesAt: SOON_ENDS_AT,
    toKey: keyOfPeriod("password-reminder"),
  },
};

export const EMAIL_KINDS = Object.keys(OWED_FORMS) as BillingEmailKind[];

export type OwedEmail = {
  buyer: User;
  onSale: ProductOnSale;
  subscription: Subscription;
  email: BillingEmail;
};

type OwedEmailOptions = {
  onSale?: ProductOnSale;
  row?: SubscriptionOverrides;
  facts?: Record<string, unknown>;
  email?: Partial<Prisma.BillingEmailUncheckedCreateInput>;
};

const asStored = (facts: Record<string, unknown>): Prisma.InputJsonValue =>
  toInputJson(JSON.parse(JSON.stringify(facts)));

type LetterOverrides = Required<Pick<OwedEmailOptions, "facts" | "email">>;

const oweWithLink = async (
  subscription: Subscription,
  eventKey: string,
  { facts, email }: LetterOverrides,
): Promise<BillingEmail> => {
  const { currentPeriodEnd: periodEnd } = subscription;

  await prisma.$transaction((tx) =>
    oweLetterWithLinkInTx(
      tx,
      subscription,
      { kind: "PASSWORD_REMINDER", periodEnd, facts: { accessEndsAt: periodEnd } },
      PURCHASE_NOW,
    ),
  );

  const { facts: written } = await cleanupRaw.billingEmail.findUniqueOrThrow({
    where: { eventKey },
  });

  return cleanupRaw.billingEmail.update({
    where: { eventKey },
    data: {
      facts: asStored({ ...passwordReminderFactsSchema.parse(written), ...facts }),
      ...email,
    },
  });
};

export const createOwedEmail = async (
  ids: BillingFixtureIds,
  kind: BillingEmailKind,
  { onSale: given, row = {}, facts = {}, email = {} }: OwedEmailOptions = {},
): Promise<OwedEmail> => {
  const form = OWED_FORMS[kind];
  const isWithLink = kind === "PASSWORD_REMINDER";
  const buyer = await (isWithLink ? createTrackedBuyerWithoutPassword : createTrackedBuyer)(ids);
  const onSale = given ?? (await createProductOnSale(ids));
  const hasCard = form.row.autoRenew === true && !CARDLESS_STATUSES.has(form.row.status);
  const subscription = await createPaidSubscription(buyer.id, onSale, {
    ...form.row,
    cardToken: hasCard ? encryptCardToken(CARD_TOKEN, buyer.id) : null,
    ...row,
  });

  const eventKey = form.toKey(subscription);
  const owed = isWithLink
    ? await oweWithLink(subscription, eventKey, { facts, email })
    : await cleanupRaw.billingEmail.create({
        data: {
          eventKey,
          kind,
          subscriptionId: subscription.id,
          facts: asStored({ productTitle: onSale.product.title, ...form.facts, ...facts }),
          createdAt: PURCHASE_NOW,
          lapsesAt: form.lapsesAt,
          ...email,
        },
      });

  return { buyer, onSale, subscription, email: owed };
};

export const createOwedCrowd = async (
  ids: BillingFixtureIds,
  count: number,
  kind: BillingEmailKind = "ACTIVE",
): Promise<OwedEmail[]> => {
  const onSale = await createProductOnSale(ids);
  const crowd: OwedEmail[] = [];

  for (let place = 0; place < count; place++) {
    const createdAt = after(PURCHASE_NOW, place - count);

    crowd.push(await createOwedEmail(ids, kind, { onSale, email: { createdAt } }));
  }

  return crowd;
};

export const readEmail = ({ email }: Pick<OwedEmail, "email">): Promise<BillingEmail> =>
  cleanupRaw.billingEmail.findUniqueOrThrow({ where: { id: email.id } });

export const listEmailsOf = (userId: string): Promise<BillingEmail[]> =>
  cleanupRaw.billingEmail.findMany({
    where: { subscription: { userId } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

export const keysSentBy = ({ sent }: Pick<FakeEmail, "sent">): string[] =>
  sent.map(({ idempotencyKey }) => idempotencyKey);

export const keysOf = (owed: OwedEmail[]): string[] => owed.map(({ email }) => email.eventKey);

export const sendList = (
  { sendEmail }: Pick<FakeEmail, "sendEmail">,
  { now }: Pick<Clock, "now">,
  { limit = LIST_LIMIT, ms = LIST_MS, isFirstTryOnly = false } = {},
): Promise<ListResult> =>
  sendOwedEmails({ sendEmail, now }, { limit, deadline: after(now(), ms), isFirstTryOnly });
