import { PageSlug, type PublicPageSlug } from "@repo/contracts/cms/pages";

export const MENU_PAGES = [
  PageSlug.HOME,
  PageSlug.STOREFRONT,
  PageSlug.ABOUT,
  PageSlug.BLOG,
  PageSlug.FAQ,
  PageSlug.CONTACT,
] as const satisfies readonly PublicPageSlug[];

export const TRANSLATED_PAGES: readonly PublicPageSlug[] = [
  PageSlug.HOME,
  PageSlug.STOREFRONT,
  PageSlug.ABOUT,
  PageSlug.CONTACT,
  PageSlug.FAQ,
];
