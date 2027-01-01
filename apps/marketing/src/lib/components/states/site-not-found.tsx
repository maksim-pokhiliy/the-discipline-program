"use client";

import { type ReactNode } from "react";

import { NotFoundPageContent } from "@repo/ui/error-pages";

import { useSite } from "@app/lib/site";

export const SiteNotFound = (): ReactNode => {
  const { chrome, href, langAttribute } = useSite();
  const { locale, words } = chrome.errors;

  return (
    <NotFoundPageContent
      title={words.notFoundTitle.text}
      homeLabel={words.homeLabel.text}
      homeHref={href("/")}
      lang={langAttribute(locale)}
    />
  );
};
