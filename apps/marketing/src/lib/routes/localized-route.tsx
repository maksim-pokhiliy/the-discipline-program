import { type ReactElement } from "react";

import { type Metadata } from "next";

import { requirePageLocale } from "@app/lib/site/server";

import { type SitePage } from "./define-site-page";

export type LocalizedRouteProps = { params: Promise<{ locale: string }> };

export type LocalizedRoute = {
  generateMetadata: (props: LocalizedRouteProps) => Promise<Metadata>;
  Page: (props: LocalizedRouteProps) => Promise<ReactElement>;
};

export const localizedRoute = (page: SitePage): LocalizedRoute => ({
  generateMetadata: async ({ params }) =>
    page.readMetadata(await requirePageLocale((await params).locale)),
  Page: async ({ params }) => page.render(await requirePageLocale((await params).locale)),
});
