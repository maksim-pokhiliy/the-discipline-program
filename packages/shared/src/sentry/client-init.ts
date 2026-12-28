import * as Sentry from "@sentry/nextjs";

import { hasTokenInPath, withoutAddressSecrets } from "./address-secrets";

export type SentryClientInitOptions = {
  dsn: string | undefined;
  environment: string;
  tracesSampleRate: number;
  replaysSessionSampleRate: number;
  replaysOnErrorSampleRate: number;
  debug?: boolean;
};

const createReplayIntegrations = () =>
  hasTokenInPath(globalThis.location.pathname)
    ? []
    : [
        Sentry.replayIntegration({
          maskAllText: true,
          maskAllInputs: true,
          blockAllMedia: true,
        }),
      ];

export const createSentryClientInit = (options: SentryClientInitOptions): (() => void) => {
  return () => {
    if (!options.dsn) {
      return;
    }

    Sentry.init({
      dsn: options.dsn,
      environment: options.environment,
      tracesSampleRate: options.tracesSampleRate,
      replaysSessionSampleRate: options.replaysSessionSampleRate,
      replaysOnErrorSampleRate: options.replaysOnErrorSampleRate,
      integrations: createReplayIntegrations(),
      beforeSend: withoutAddressSecrets,
      beforeSendTransaction: withoutAddressSecrets,
      beforeSendSpan: withoutAddressSecrets,
      debug: options.debug ?? false,
    });
  };
};
