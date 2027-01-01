"use client";

import { type ReactNode } from "react";

import { ErrorPageContent } from "@repo/ui/error-pages";

import { useSite } from "@app/lib/site";

export type SiteErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export const SiteError = ({ error, reset }: SiteErrorProps): ReactNode => {
  const { chrome, href, langAttribute } = useSite();
  const { locale, words } = chrome.errors;

  return (
    <ErrorPageContent
      error={error}
      reset={reset}
      glyph={words.errorGlyph.text}
      title={words.errorTitle.text}
      errorIdLabel={words.errorIdLabel.text}
      retryLabel={words.retryLabel.text}
      homeLabel={words.homeLabel.text}
      homeHref={href("/")}
      lang={langAttribute(locale)}
    />
  );
};
