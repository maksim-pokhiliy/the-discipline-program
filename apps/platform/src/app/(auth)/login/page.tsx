import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/common";
import { SuspenseWrapper } from "@repo/ui";

import { type PageSearchParams } from "@app/lib/server/page-language";
import { en } from "@app/lib/words/en";
import { PlatformLoginPage } from "@app/modules/auth";

type LoginPageProps = {
  searchParams: Promise<PageSearchParams>;
};

const ENGLISH = { code: DEFAULT_LOCALE_CODE, tag: en.tag };

export const generateMetadata = async (_props: LoginPageProps): Promise<Metadata> => ({});

const LoginPage = (_props: LoginPageProps) => {
  const { frame, fields, login } = en.words;

  return (
    <SuspenseWrapper>
      <PlatformLoginPage
        language={ENGLISH}
        languages={[]}
        words={{ frame, fields, login }}
        callbackUrl={null}
      />
    </SuspenseWrapper>
  );
};

export default LoginPage;
