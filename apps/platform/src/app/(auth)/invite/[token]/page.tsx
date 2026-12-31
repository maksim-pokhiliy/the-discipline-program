import type { Metadata } from "next";

import { iamInviteTokenApi } from "@repo/api-server/iam";
import { DEFAULT_LOCALE_CODE } from "@repo/contracts/common";
import { GoneError } from "@repo/errors";

import { type PageSearchParams } from "@app/lib/server/page-language";
import { en } from "@app/lib/words/en";
import { InviteInvalidView, InviteView, LetterAgainView } from "@app/modules/invite";

type InvitePageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<PageSearchParams>;
};

const ENGLISH = { code: DEFAULT_LOCALE_CODE, tag: en.tag };

export const generateMetadata = async (_props: InvitePageProps): Promise<Metadata> => ({});

const InvitePage = async ({ params }: InvitePageProps) => {
  const { token } = await params;
  const { frame, fields, newPassword, invite: inviteWords, letterAgain, inviteInvalid } = en.words;

  try {
    const invite = await iamInviteTokenApi.validate(token);

    return (
      <InviteView
        token={token}
        invite={invite}
        language={ENGLISH}
        languages={[]}
        words={{ frame, fields, newPassword, invite: inviteWords }}
      />
    );
  } catch (error) {
    if (error instanceof GoneError) {
      const canAskForLetter = await iamInviteTokenApi.canAskForLetter(token);

      return canAskForLetter ? (
        <LetterAgainView
          token={token}
          language={ENGLISH}
          languages={[]}
          words={{ frame, letterAgain, inviteInvalid }}
        />
      ) : (
        <InviteInvalidView language={ENGLISH} languages={[]} words={{ frame, inviteInvalid }} />
      );
    }

    throw error;
  }
};

export default InvitePage;
