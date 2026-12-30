import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import {
  type OpenSessionDetailView,
  type SessionDetailResponse,
} from "@repo/contracts/lms/session-detail";
import { NotFoundError } from "@repo/errors";

import { prisma } from "../../../db/client";
import { findOrThrow } from "../../../utils";
import { resolveSessionAccess } from "../_shared";
import { loadAthleteLoadContext } from "../athlete-records";

import { buildSessionDetail, collectExerciseIds } from "./build-session-detail";
import { sessionDetailInclude } from "./session-detail.types";

const loadOpenSession = async (
  userId: string,
  sessionId: string,
): Promise<OpenSessionDetailView> => {
  const session = await findOrThrow(
    prisma.session.findUnique({ where: { id: sessionId }, include: sessionDetailInclude }),
    "Session",
  );

  const ctx = await loadAthleteLoadContext(userId, collectExerciseIds(session));

  const performed = await prisma.performedSession.findMany({
    where: { sessionId, userId },
    orderBy: { performedAt: "asc" },
  });

  const latestResults = await prisma.benchmarkResult.findMany({
    where: { userId, plannedSchema: { block: { session: { id: sessionId } } } },
    orderBy: [{ recordedAt: "asc" }, { id: "asc" }],
    select: { plannedSchemaId: true, result: true, recordedAt: true },
  });

  return buildSessionDetail({ session, ctx, performed, latestResults });
};

export const lmsSessionDetailApi = {
  getDetail: async (userId: string, sessionId: string): Promise<SessionDetailResponse> => {
    const reached = await resolveSessionAccess(sessionId, userId, new Date());

    if (reached === null) {
      throw new NotFoundError("Session not found");
    }

    const { access, planTitle } = reached;

    return access === EnrollmentAccess.OPEN
      ? loadOpenSession(userId, sessionId)
      : { access, planId: "cnotimplemented", planTitle };
  },
};
