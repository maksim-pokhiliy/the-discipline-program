import { type ReactElement, useState } from "react";

import { ThemeProvider } from "@mui/material/styles";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type RenderResult } from "@testing-library/react";
import type { Metadata } from "next";
import { renderToString } from "react-dom/server";

import { GoneError } from "@repo/errors";
import { theme } from "@repo/mui";
import { Toaster } from "@repo/ui";

import ForgotPasswordPage, {
  generateMetadata as forgotPasswordMetadata,
} from "@app/app/(auth)/forgot-password/page";
import InvitePage, {
  generateMetadata as inviteMetadata,
} from "@app/app/(auth)/invite/[token]/page";
import LoginPage, { generateMetadata as loginMetadata } from "@app/app/(auth)/login/page";
import ResetPasswordPage, {
  generateMetadata as resetPasswordMetadata,
} from "@app/app/(auth)/reset-password/[token]/page";
import { type PageSearchParams } from "@app/lib/server/page-language";

import { render } from "./render";
import { canAskForLetter, TOKEN, validateInvite, validateReset } from "./sign-in-mocks";

export const EMAIL = "anna@orders.test";
export const NAME = "Марта";

const HOUR_MS = 60 * 60 * 1000;
const params = Promise.resolve({ token: TOKEN });
const gone = () => new GoneError("Server words about a dead link");

const drawInvite = async (query: PageSearchParams) =>
  InvitePage({ params, searchParams: Promise.resolve(query) });

const drawReset = async (query: PageSearchParams) =>
  ResetPasswordPage({ params, searchParams: Promise.resolve(query) });

export const VIEWS = {
  "the sign-in": async (query: PageSearchParams) =>
    LoginPage({ searchParams: Promise.resolve(query) }),
  "the forgotten password": async (query: PageSearchParams) =>
    ForgotPasswordPage({ searchParams: Promise.resolve(query) }),
  "the invitation": async (query: PageSearchParams) => {
    validateInvite.mockResolvedValue({
      email: EMAIL,
      recipientName: NAME,
      expiresAt: new Date(Date.now() + 5 * HOUR_MS),
    });

    return drawInvite(query);
  },
  "the dead link with a new letter": async (query: PageSearchParams) => {
    validateInvite.mockRejectedValue(gone());
    canAskForLetter.mockResolvedValue(true);

    return drawInvite(query);
  },
  "the dead invitation": async (query: PageSearchParams) => {
    validateInvite.mockRejectedValue(gone());
    canAskForLetter.mockResolvedValue(false);

    return drawInvite(query);
  },
  "the reset": async (query: PageSearchParams) => {
    validateReset.mockResolvedValue({ email: EMAIL });

    return drawReset(query);
  },
  "the dead reset link": async (query: PageSearchParams) => {
    validateReset.mockRejectedValue(gone());

    return drawReset(query);
  },
} satisfies Record<string, (query: PageSearchParams) => Promise<ReactElement>>;

export type ViewName = keyof typeof VIEWS;

export const VIEW_NAMES = [
  "the sign-in",
  "the forgotten password",
  "the invitation",
  "the dead link with a new letter",
  "the dead invitation",
  "the reset",
  "the dead reset link",
] as const satisfies readonly ViewName[];

export const METADATA: Record<string, (query: PageSearchParams) => Promise<Metadata>> = {
  "/login": async (query) => loginMetadata({ searchParams: Promise.resolve(query) }),
  "/forgot-password": async (query) =>
    forgotPasswordMetadata({ searchParams: Promise.resolve(query) }),
  "/invite/[token]": async (query) =>
    inviteMetadata({ params, searchParams: Promise.resolve(query) }),
  "/reset-password/[token]": async (query) =>
    resetPasswordMetadata({ params, searchParams: Promise.resolve(query) }),
};

export const show = (page: ReactElement): RenderResult =>
  render(
    <>
      {page}
      <Toaster position="top-right" />
    </>,
  );

export const openView = async (
  view: ViewName,
  query: PageSearchParams = {},
): Promise<RenderResult> => show(await VIEWS[view](query));

const ServerRequest = ({ children }: { children: ReactElement }) => {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>{children}</ThemeProvider>
    </QueryClientProvider>
  );
};

export const firstHtmlOf = async (
  view: ViewName,
  query: PageSearchParams = {},
): Promise<HTMLElement> => {
  const page = await VIEWS[view](query);
  const html = renderToString(<ServerRequest>{page}</ServerRequest>);

  return new DOMParser().parseFromString(html, "text/html").body;
};
