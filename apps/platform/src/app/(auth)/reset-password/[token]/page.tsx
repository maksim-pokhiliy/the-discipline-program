import type { Metadata } from "next";

import { iamPasswordResetApi } from "@repo/api-server/iam";
import { DEFAULT_LOCALE_CODE } from "@repo/contracts/common";
import { GoneError } from "@repo/errors";

import { type PageSearchParams } from "@app/lib/server/page-language";
import { en } from "@app/lib/words/en";
import { ResetPasswordInvalidView, ResetPasswordView } from "@app/modules/password-reset";

type ResetPasswordPageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<PageSearchParams>;
};

const ENGLISH = { code: DEFAULT_LOCALE_CODE, tag: en.tag };

export const generateMetadata = async (_props: ResetPasswordPageProps): Promise<Metadata> => ({});

const ResetPasswordPage = async ({ params }: ResetPasswordPageProps) => {
  const { token } = await params;
  const { frame, fields, newPassword, resetPassword, resetInvalid } = en.words;

  try {
    const { email } = await iamPasswordResetApi.validate(token);

    return (
      <ResetPasswordView
        token={token}
        email={email}
        language={ENGLISH}
        languages={[]}
        words={{ frame, fields, newPassword, resetPassword }}
      />
    );
  } catch (error) {
    if (error instanceof GoneError) {
      return (
        <ResetPasswordInvalidView
          language={ENGLISH}
          languages={[]}
          words={{ frame, resetInvalid }}
        />
      );
    }

    throw error;
  }
};

export default ResetPasswordPage;
