import { type ReactElement, type ReactNode, useState } from "react";

import { ThemeProvider } from "@mui/material/styles";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  render as baseRender,
  type RenderOptions,
  type RenderResult,
} from "@testing-library/react";

import { theme } from "@repo/mui";

import { type SiteData, SiteProvider } from "@app/lib/site";

import { installBrowserStubs } from "./browser";
import { ENGLISH_SITE } from "./site.fixtures";

const createTestQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

const Providers = ({ children }: { children: ReactNode }) => {
  const [queryClient] = useState(createTestQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>{children}</ThemeProvider>
    </QueryClientProvider>
  );
};

type PlainRenderOptions = Omit<RenderOptions, "wrapper">;

export const renderPlain = (ui: ReactElement, options?: PlainRenderOptions): RenderResult => {
  installBrowserStubs();

  return baseRender(ui, { wrapper: Providers, ...options });
};

export const renderOnSite = (ui: ReactElement, site: SiteData = ENGLISH_SITE): RenderResult =>
  renderPlain(<SiteProvider site={site}>{ui}</SiteProvider>);
