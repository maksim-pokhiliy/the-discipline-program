import { type QueryClient } from "@tanstack/react-query";

type HandleSessionWriteErrorArgs = {
  queryClient: QueryClient;
  sessionId: string;
  error: Error;
  fallback: string;
};

export const handleSessionWriteError = (_args: HandleSessionWriteErrorArgs): void => {
  throw new Error("handleSessionWriteError is not implemented");
};
