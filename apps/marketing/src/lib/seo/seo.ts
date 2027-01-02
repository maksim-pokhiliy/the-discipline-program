import { baseEnv } from "@repo/env/base";

type OrganizationConfig = {
  name: string;
  url: string;
  logo: string;
  founder: {
    name: string;
  };
};

type SeoConfig = {
  siteName: string;
  siteUrl: string;
  defaultOgImage: string;
  twitterHandle: string;
  organization: OrganizationConfig;
};

export const SEO_CONFIG: SeoConfig = {
  siteName: "The Discipline Program",
  siteUrl: baseEnv.NEXT_PUBLIC_MARKETING_URL,
  defaultOgImage: "/images/pages/home/hero.png",
  twitterHandle: "@discipline_program",
  organization: {
    name: "The Discipline Program",
    url: baseEnv.NEXT_PUBLIC_MARKETING_URL,
    logo: "/icons/logo.svg",
    founder: {
      name: "Denis Sergeev",
    },
  },
};
