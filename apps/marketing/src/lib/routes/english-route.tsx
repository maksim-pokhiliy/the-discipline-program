import { type ReactElement } from "react";

import { type Metadata } from "next";

import { type SitePage } from "./define-site-page";

export type EnglishRoute = {
  generateMetadata: () => Promise<Metadata>;
  Page: () => Promise<ReactElement>;
};

export const englishRoute = (_page: SitePage): EnglishRoute => {
  throw new Error("englishRoute is not implemented");
};
