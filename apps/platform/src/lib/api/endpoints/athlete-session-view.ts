import { type ApiClient } from "@repo/api-client";
import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import type { SessionDetailResponse } from "@repo/contracts/lms/session-detail";

export const createAthleteSessionViewAPI = (client: ApiClient) => ({
  get: async (sessionId: string): Promise<SessionDetailResponse> => {
    const response = await client.request<SessionDetailResponse>(
      `/api/platform/athlete/sessions/${sessionId}`,
    );

    if (response.access === EnrollmentAccess.CLOSED) {
      throw new Error("athleteSessionView.get is not implemented for a closed session");
    }

    return {
      ...response,
      session: {
        ...response.session,
        completedAt:
          response.session.completedAt === null ? null : new Date(response.session.completedAt),
      },
    };
  },
});
