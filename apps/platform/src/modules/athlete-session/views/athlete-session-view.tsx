"use client";

import { type ReactElement } from "react";

import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import { QueryWrapper } from "@repo/ui";

import { useAthleteSessionView } from "@app/lib/hooks";

import { ClosedSession, SessionContent } from "../components";
import { LOADING_LABEL } from "../utils/athlete-session.constants";

export type AthleteSessionViewProps = {
  sessionId: string;
};

export const AthleteSessionView = ({ sessionId }: AthleteSessionViewProps): ReactElement => {
  const { data, isLoading, error } = useAthleteSessionView(sessionId);

  return (
    <QueryWrapper isLoading={isLoading} error={error} data={data} loadingMessage={LOADING_LABEL}>
      {(loaded) =>
        loaded.access === EnrollmentAccess.CLOSED ? (
          <ClosedSession planTitle={loaded.planTitle} />
        ) : (
          <SessionContent data={loaded} />
        )
      }
    </QueryWrapper>
  );
};
