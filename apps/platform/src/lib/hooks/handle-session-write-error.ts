import { type QueryClient } from "@tanstack/react-query";

import { SubscriptionInactiveError } from "@repo/errors";
import { notifyError } from "@repo/query";

import { platformKeys } from "../api/keys";

type HandleSessionWriteErrorArgs = {
  queryClient: QueryClient;
  sessionId: string;
  error: Error;
  fallback: string;
};

export const handleSessionWriteError = ({
  queryClient,
  sessionId,
  error,
  fallback,
}: HandleSessionWriteErrorArgs): void => {
  notifyError(error, fallback);

  if (error instanceof SubscriptionInactiveError) {
    queryClient.invalidateQueries({ queryKey: platformKeys.athleteSessionView.detail(sessionId) });
    queryClient.invalidateQueries({ queryKey: platformKeys.planTimetable.data() });
  }
};
