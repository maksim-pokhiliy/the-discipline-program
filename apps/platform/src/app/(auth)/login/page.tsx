import type { Metadata } from "next";

import {
  firstValueOf,
  type PageSearchParams,
  readPageMetadata,
  readSpokenPage,
} from "@app/lib/server/page-language";
import { PlatformLoginPage } from "@app/modules/auth";

type LoginPageProps = {
  searchParams: Promise<PageSearchParams>;
};

export const generateMetadata = async ({ searchParams }: LoginPageProps): Promise<Metadata> =>
  readPageMetadata(searchParams);

const LoginPage = async ({ searchParams }: LoginPageProps) => {
  const { language, languages, words } = await readSpokenPage(searchParams);
  const { frame, fields, login } = words;
  const { callbackUrl } = await searchParams;

  return (
    <PlatformLoginPage
      language={language}
      languages={languages}
      words={{ frame, fields, login }}
      callbackUrl={firstValueOf(callbackUrl)}
    />
  );
};

export default LoginPage;
