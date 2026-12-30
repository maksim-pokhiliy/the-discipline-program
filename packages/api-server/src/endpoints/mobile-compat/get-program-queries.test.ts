import { afterEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { LEGACY_LEVEL_PRO } from "../../test/golden-fixture";
import {
  closedSubscription,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  type EnrollmentForm,
  openSubscription,
  PAUSED,
  type ProgramAthlete,
  readProgram,
  trainingDay,
  utcDate,
} from "../../test/mobile-program-fixtures";

import { createGetProgramApi } from "./get-program";

const ids = createBillingFixtureIds();

const DATE = "2026-12-10";
const DAYS = [trainingDay(DATE, "wall balls")];
const PRISMA_CALLS_OF_A_REQUEST = 2;
const STATEMENTS_WITHOUT_A_SUBSCRIPTION = 2;

const OPEN: EnrollmentForm = { subscription: openSubscription() };
const CLOSED: EnrollmentForm = { subscription: closedSubscription() };

const READ_METHODS = [
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
] as const;

type ReadDelegate = Record<(typeof READ_METHODS)[number], (...args: never[]) => unknown>;

const recordPrismaCalls = (): (() => number) => {
  const delegates: ReadDelegate[] = [
    prisma.planEnrollment,
    prisma.trainingPlan,
    prisma.mobilePublishLink,
    prisma.mobilePublishedDay,
    prisma.mobileLegacyIdentity,
    prisma.subscription,
    prisma.product,
    prisma.user,
  ];
  const spies = [
    ...delegates.flatMap((delegate) => READ_METHODS.map((method) => vi.spyOn(delegate, method))),
    vi.spyOn(prisma, "$queryRaw"),
  ];

  return () => spies.reduce((total, spy) => total + spy.mock.calls.length, 0);
};

const createAthleteWith = async (forms: (EnrollmentForm | null)[]): Promise<ProgramAthlete> => {
  const athlete = await createProgramAthlete(ids, "GENERAL");

  for (const form of forms) {
    const planId = await createLinkedPlan(ids, athlete, DAYS);

    if (form) {
      await enroll(ids, planId, athlete, form);
    }
  }

  return athlete;
};

const recordStatements = async (
  { identity }: ProgramAthlete,
  date: string,
): Promise<{ statements: string[]; kind: string }> => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubGlobal("prisma", undefined);
  vi.resetModules();

  const { logger } = await import("@repo/shared");
  const { prisma: loggedPrisma } = await import("../../db/client");
  const { createGetProgramApi: createLoggedApi } = await import("./get-program");
  const log = vi.spyOn(logger, "info").mockImplementation(() => undefined);

  try {
    const { kind } = await createLoggedApi().getProgram(identity, identity.legacyUserId, date);

    return {
      kind,
      statements: log.mock.calls
        .filter(([message]) => message === "Prisma query")
        .map(([, data]) => String(data?.query)),
    };
  } finally {
    await loggedPrisma.$disconnect();
  }
};

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  await cleanupBillingFixtures(ids);
});

describe("the database calls of one program request", () => {
  it.each<[name: string, forms: (EnrollmentForm | null)[]]>([
    ["no enrollment", [null]],
    ["an open program", [OPEN]],
    ["a closed program", [CLOSED]],
    ["three closed programs", [CLOSED, CLOSED, CLOSED]],
    ["an open, a closed and a paused program", [OPEN, CLOSED, { ...PAUSED, ...OPEN }]],
  ])("are two for an athlete with %s", async (_name, forms) => {
    const athlete = await createAthleteWith(forms);
    const countCalls = recordPrismaCalls();

    await readProgram(athlete, DATE);

    expect(countCalls()).toBe(PRISMA_CALLS_OF_A_REQUEST);
  });

  it("are none for a foreign userId of a closed athlete", async () => {
    const athlete = await createAthleteWith([CLOSED]);
    const countCalls = recordPrismaCalls();

    await createGetProgramApi().getProgram(
      athlete.identity,
      athlete.identity.legacyUserId + 1,
      DATE,
    );

    expect(countCalls()).toBe(0);
  });
});

describe("the SQL statements of one program request", () => {
  it.each<[name: string, form: EnrollmentForm | null]>([
    ["no enrollment", null],
    ["an enrollment without a subscription", {}],
  ])("are one more than the day alone for an athlete with %s", async (_name, form) => {
    const athlete = await createAthleteWith([form]);
    const { statements, kind } = await recordStatements(athlete, DATE);

    expect(statements).toHaveLength(STATEMENTS_WITHOUT_A_SUBSCRIPTION);
    expect(kind).toBe("ok-json");
  });
});

describe("the read of the day", () => {
  it.each<[name: string, form: EnrollmentForm | null]>([
    ["no enrollment", null],
    ["an active enrollment without a subscription", {}],
    ["a paused enrollment without a subscription", PAUSED],
    ["an open subscription", OPEN],
  ])(
    "asks for the newest day of his level and names no plan for an athlete with %s",
    async (_name, form) => {
      const athlete = await createAthleteWith([form]);
      const readDay = vi.spyOn(prisma.mobilePublishedDay, "findFirst");

      await readProgram(athlete, DATE);

      expect(readDay.mock.calls).toEqual([
        [
          {
            where: {
              scheduledDate: utcDate(DATE),
              isRestDay: { not: null },
              link: { channel: "GENERAL", legacyLevelId: LEGACY_LEVEL_PRO },
            },
            orderBy: [{ publishedAt: "desc" }, { legacyRowId: "desc" }],
            select: { legacyRowId: true, scheduledDate: true, isRestDay: true, dailyProgram: true },
          },
        ],
      ]);
    },
  );
});
