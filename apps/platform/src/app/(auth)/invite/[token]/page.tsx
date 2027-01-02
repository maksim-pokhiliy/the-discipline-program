import type { Metadata } from "next";

import { iamInviteTokenApi } from "@repo/api-server/iam";
import { GoneError } from "@repo/errors";

import {
  type PageSearchParams,
  readPageMetadata,
  readSpokenPage,
} from "@app/lib/server/page-language";
import { InviteInvalidView, InviteView, LetterAgainView } from "@app/modules/invite";

type InvitePageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<PageSearchParams>;
};

export const generateMetadata = async ({ searchParams }: InvitePageProps): Promise<Metadata> =>
  readPageMetadata(searchParams);

const InvitePage = async ({ params, searchParams }: InvitePageProps) => {
  const { token } = await params;
  const { language, languages, words } = await readSpokenPage(searchParams);
  const { frame, fields, newPassword, invite: inviteWords, letterAgain, inviteInvalid } = words;
  const spoken = { language, languages };

  try {
    const invite = await iamInviteTokenApi.validate(token);

    return (
      <InviteView
        {...spoken}
        token={token}
        invite={invite}
        words={{ frame, fields, newPassword, invite: inviteWords }}
      />
    );
  } catch (error) {
    if (error instanceof GoneError) {
      const canAskForLetter = await iamInviteTokenApi.canAskForLetter(token);

      return canAskForLetter ? (
        <LetterAgainView {...spoken} token={token} words={{ frame, letterAgain, inviteInvalid }} />
      ) : (
        <InviteInvalidView {...spoken} words={{ frame, inviteInvalid }} />
      );
    }

    throw error;
  }
};

export default InvitePage;
