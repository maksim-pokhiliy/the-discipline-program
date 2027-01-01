"use client";

import { type ComponentProps, type ReactNode } from "react";

import type Link from "next/link";

export type SiteLinkProps = Omit<ComponentProps<typeof Link>, "href"> & { href: string };

export const SiteLink = (_props: SiteLinkProps): ReactNode => null;
