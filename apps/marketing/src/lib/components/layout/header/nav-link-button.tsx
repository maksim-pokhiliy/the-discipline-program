"use client";

import { Button, type ButtonProps } from "@mui/material";
import { usePathname } from "next/navigation";

import { isActiveHref } from "@repo/ui";

import { SiteLink, useSite } from "@app/lib/site";

import { NAV_LINK_PADDING_X } from "./header.constants";

export type NavLinkButtonProps = {
  href: string;
  exact?: boolean;
} & Omit<ButtonProps, "href" | "color" | "variant">;

const navLinkSx = { borderRadius: 0, py: 2, px: NAV_LINK_PADDING_X, whiteSpace: "nowrap" };

export const NavLinkButton = ({ href, exact = false, sx, ...props }: NavLinkButtonProps) => {
  const pathname = usePathname();
  const site = useSite();

  const isActive = isActiveHref(site.href(href), pathname, exact);
  const color: ButtonProps["color"] = isActive ? "primary" : "secondary";

  return (
    <Button
      component={SiteLink}
      href={href}
      variant="text"
      color={color}
      aria-current={isActive ? "page" : undefined}
      sx={[navLinkSx, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}
      {...props}
    />
  );
};
