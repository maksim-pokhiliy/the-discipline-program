import { type ReactElement } from "react";

import { type Metadata } from "next";

import { type SitePage } from "./define-site-page";

export type LocalizedRouteProps = { params: Promise<{ locale: string }> };

export type LocalizedRoute = {
  generateMetadata: (props: LocalizedRouteProps) => Promise<Metadata>;
  Page: (props: LocalizedRouteProps) => Promise<ReactElement>;
};

export const localizedRoute = (_page: SitePage): LocalizedRoute => {
  throw new Error("localizedRoute is not implemented");
};
