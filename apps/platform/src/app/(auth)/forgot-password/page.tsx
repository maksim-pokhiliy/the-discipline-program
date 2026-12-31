import type { Metadata } from "next";

import {
  type PageSearchParams,
  readPageMetadata,
  readSpokenPage,
} from "@app/lib/server/page-language";
import { ForgotPasswordView } from "@app/modules/password-reset";

type ForgotPasswordPageProps = {
  searchParams: Promise<PageSearchParams>;
};

export const generateMetadata = async ({
  searchParams,
}: ForgotPasswordPageProps): Promise<Metadata> => readPageMetadata(searchParams);

const ForgotPasswordPage = async ({ searchParams }: ForgotPasswordPageProps) => {
  const { language, languages, words } = await readSpokenPage(searchParams);
  const { frame, fields, forgotPassword } = words;

  return (
    <ForgotPasswordView
      language={language}
      languages={languages}
      words={{ frame, fields, forgotPassword }}
    />
  );
};

export default ForgotPasswordPage;
