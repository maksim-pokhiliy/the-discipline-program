"use client";

import { type ComponentProps, type ReactNode } from "react";

import Link from "next/link";

import { useSite } from "./use-site";

export type SiteLinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

export const SiteLink = ({ href, ...props }: SiteLinkProps): ReactNode => {
  const site = useSite();

  return <Link {...props} href={site.href(href)} />;
};
