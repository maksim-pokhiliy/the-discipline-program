import type { Metadata } from "next";

import { iamPasswordResetApi } from "@repo/api-server/iam";
import { GoneError } from "@repo/errors";

import {
  type PageSearchParams,
  readPageMetadata,
  readSpokenPage,
} from "@app/lib/server/page-language";
import { ResetPasswordInvalidView, ResetPasswordView } from "@app/modules/password-reset";

type ResetPasswordPageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<PageSearchParams>;
};

export const generateMetadata = async ({
  searchParams,
}: ResetPasswordPageProps): Promise<Metadata> => readPageMetadata(searchParams);

const ResetPasswordPage = async ({ params, searchParams }: ResetPasswordPageProps) => {
  const { token } = await params;
  const { language, languages, words } = await readSpokenPage(searchParams);
  const { frame, fields, newPassword, resetPassword, resetInvalid } = words;
  const spoken = { language, languages };

  try {
    const { email } = await iamPasswordResetApi.validate(token);

    return (
      <ResetPasswordView
        {...spoken}
        token={token}
        email={email}
        words={{ frame, fields, newPassword, resetPassword }}
      />
    );
  } catch (error) {
    if (error instanceof GoneError) {
      return <ResetPasswordInvalidView {...spoken} words={{ frame, resetInvalid }} />;
    }

    throw error;
  }
};

export default ResetPasswordPage;
