import { type ReactNode } from "react";

import { screen } from "@testing-library/react";

import { MarketingHeader, SkipLink } from "@app/lib/components/layout";
import { PreviewFrame } from "@app/lib/components/layout/preview";

import { setMockAddress } from "./mocks";
import { renderOnSite } from "./render";

type PreviewedSite = { language?: string; children?: ReactNode };

export const renderPreviewedSite = ({
  language = "Ukrainian",
  children,
}: PreviewedSite = {}): void => {
  setMockAddress("/uk");
  renderOnSite(
    <PreviewFrame language={language} locale="uk">
      <SkipLink />
      <MarketingHeader />
      {children}
    </PreviewFrame>,
  );
};

export const readStrip = (): HTMLElement =>
  screen.getByRole("region", { name: "Language preview" });
