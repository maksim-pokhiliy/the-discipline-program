import { PageSlug, type PublicPageSlug } from "@repo/contracts/cms/pages";
import type { MarketingNavigationConfig } from "@repo/shared";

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

export const MARKETING_NAVIGATION: MarketingNavigationConfig = {
  headerLinks: [
    { text: "Home", href: "/" },
    { text: "Programs", href: "/storefront" },
    { text: "About", href: "/about" },
    { text: "Blog", href: "/blog" },
    { text: "FAQ", href: "/faq" },
    { text: "Contact", href: "/contact" },
  ],

  footerLinks: [],
};
