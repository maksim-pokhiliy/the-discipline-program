"use client";

import { type ReactNode } from "react";

import { SuspenseWrapper } from "@repo/ui";

import { useSite } from "@app/lib/site";

type GridSuspenseProps = {
  children: ReactNode;
};

export const GridSuspense = ({ children }: GridSuspenseProps) => (
  <SuspenseWrapper loadingMessage={useSite().chrome.navigation.words.loadingLabel.text}>
    {children}
  </SuspenseWrapper>
);
