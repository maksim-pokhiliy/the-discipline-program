"use client";

import { type ReactNode } from "react";

import { SkipToContent } from "@repo/ui";

import { useSite } from "@app/lib/site";

export const SkipLink = (): ReactNode => {
  const { chrome, langAttribute } = useSite();
  const { text, locale } = chrome.navigation.words.skipToContentLabel;

  return (
    <div lang={langAttribute(locale)}>
      <SkipToContent label={text} />
    </div>
  );
};
