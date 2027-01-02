"use client";

import { use } from "react";

import { type Site, SiteContext } from "./site-context";

export type { Site } from "./site-context";

export const useSite = (): Site => {
  const site = use(SiteContext);

  if (site === null) {
    throw new Error("useSite must be used inside SiteProvider");
  }

  return site;
};
