import { fireEvent, screen, within } from "@testing-library/react";

import { MarketingHeader } from "@app/lib/components/layout";
import { type SiteData } from "@app/lib/site";

import { setMockAddress } from "./mocks";
import { renderOnSite } from "./render";

type LanguageRow = {
  text: string | null;
  href: string | null;
  lang: string | null;
  hreflang: string | null;
  current: string | null;
};

export const DESKTOP_WIDTH_PX = 1440;
export const TABLET_WIDTH_PX = 1000;
export const PHONE_WIDTH_PX = 390;

export const renderHeaderAt = (address: string, site: SiteData): void => {
  setMockAddress(address);
  renderOnSite(
    <>
      <MarketingHeader />
      <input aria-label="elsewhere" />
    </>,
    site,
  );
};

export const switchButton = (label: string): HTMLElement =>
  screen.getByRole("button", { name: (name) => name.startsWith(label) });

export const languageList = (label: string): HTMLElement => {
  const listId = switchButton(label).getAttribute("aria-controls") ?? "";
  const list = document.getElementById(listId);

  if (!list) {
    throw new Error("the button of the switch controls no element of the document");
  }

  return list;
};

export const openSwitch = (label: string): void => {
  fireEvent.click(switchButton(label));
};

export const languageLinks = (label: string): HTMLElement[] =>
  within(languageList(label)).getAllByRole("link", { hidden: true });

export const languageRows = (label: string): LanguageRow[] =>
  languageLinks(label).map((link) => ({
    text: link.textContent,
    href: link.getAttribute("href"),
    lang: link.getAttribute("lang"),
    hreflang: link.getAttribute("hreflang"),
    current: link.getAttribute("aria-current"),
  }));
