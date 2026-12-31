import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/common";

import { type PageSearchParams } from "@app/lib/server/page-language";
import { en } from "@app/lib/words/en";
import { ForgotPasswordView } from "@app/modules/password-reset";

type ForgotPasswordPageProps = {
  searchParams: Promise<PageSearchParams>;
};

const ENGLISH = { code: DEFAULT_LOCALE_CODE, tag: en.tag };

export const generateMetadata = async (_props: ForgotPasswordPageProps): Promise<Metadata> => ({});

const ForgotPasswordPage = (_props: ForgotPasswordPageProps) => {
  const { frame, fields, forgotPassword } = en.words;

  return (
    <ForgotPasswordView
      language={ENGLISH}
      languages={[]}
      words={{ frame, fields, forgotPassword }}
    />
  );
};

export default ForgotPasswordPage;
