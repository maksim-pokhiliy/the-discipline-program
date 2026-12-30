import { type Prisma } from "@prisma/client";

import type { LegacyProgramOutcome, LegacyShimIdentity } from "@repo/api-routes/legacy-shim";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";

import { closedDayRow } from "./closed-day";
import { LEGACY_PLAN_INDIVIDUAL } from "./legacy-catalogs";
import { resolveProgramAccess } from "./program-access";
import {
  assembleGeneralProgramDto,
  assembleIndividualProgramDto,
  type ProgramSnapshotRow,
} from "./program-dto";
import { type LegacyProgramDto } from "./wire-schemas";

export type GetProgramDeps = {
  now?: (() => Date) | undefined;
};

export type GetProgramApi = {
  getProgram: (
    identity: LegacyShimIdentity,
    userId: number,
    scheduledDate: string,
  ) => Promise<LegacyProgramOutcome<LegacyProgramDto>>;
};

const isIndividual = ({ legacyPlanId }: LegacyShimIdentity): boolean =>
  legacyPlanId === LEGACY_PLAN_INDIVIDUAL;

const linkOf = (identity: LegacyShimIdentity): Prisma.MobilePublishLinkWhereInput =>
  isIndividual(identity)
    ? { channel: "INDIVIDUAL", legacyUserId: identity.legacyUserId }
    : { channel: "GENERAL", legacyLevelId: identity.legacyLevelId };

const readServedDay = (
  link: Prisma.MobilePublishLinkWhereInput,
  withheldPlanIds: string[],
  scheduledDate: Date,
): Promise<ProgramSnapshotRow | null> =>
  prisma.mobilePublishedDay.findFirst({
    where: {
      scheduledDate,
      isRestDay: { not: null },
      link: withheldPlanIds.length === 0 ? link : { ...link, planId: { notIn: withheldPlanIds } },
    },
    orderBy: [{ publishedAt: "desc" }, { legacyRowId: "desc" }],
    select: {
      legacyRowId: true,
      scheduledDate: true,
      isRestDay: true,
      dailyProgram: true,
    },
  });

const assembleProgramDto = (
  identity: LegacyShimIdentity,
  row: ProgramSnapshotRow,
): LegacyProgramDto =>
  isIndividual(identity)
    ? assembleIndividualProgramDto(row, identity.legacyUserId)
    : assembleGeneralProgramDto(row, identity.legacyLevelId);

export const createGetProgramApi = ({
  now = () => new Date(),
}: GetProgramDeps = {}): GetProgramApi => ({
  getProgram: async (identity, userId, scheduledDate) => {
    if (userId !== identity.legacyUserId) {
      logger.warn("mobile_shim.get_program.scope_mismatch", {
        legacyUserId: identity.legacyUserId,
        requestedUserId: userId,
      });

      return { kind: "not-found" };
    }

    const link = linkOf(identity);
    const scheduledDateValue = new Date(`${scheduledDate}T00:00:00.000Z`);

    const { withheldPlanIds, isClosed } = await resolveProgramAccess(identity.userId, link, now());
    const served = await readServedDay(link, withheldPlanIds, scheduledDateValue);

    if (served) {
      return { kind: "ok-json", payload: assembleProgramDto(identity, served) };
    }

    if (isClosed) {
      const closedDay = assembleProgramDto(identity, closedDayRow(scheduledDateValue));

      return { kind: "ok-json", payload: { ...closedDay, scheduledDate } };
    }

    return { kind: "not-found" };
  },
});
