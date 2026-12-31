"use client";

import { Stack } from "@mui/material";

import { type InviteToken } from "@repo/contracts/iam/invite-token";
import { fillCounted, fillWords } from "@repo/shared";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components/sign-in-frame";
import type { PageWords } from "@app/lib/words/words.types";

import { SetPasswordForm } from "../../components";

type InviteViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  token: string;
  invite: InviteToken;
  words: Pick<PageWords, "frame" | "fields" | "newPassword" | "invite">;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_HOURS = 24;

const restOfLifeOf = (expiresAt: Date, words: PageWords["invite"], tag: string): string => {
  const restMs = expiresAt.getTime() - Date.now();

  if (restMs <= 0) {
    return words.expiresSoon;
  }

  const hours = Math.ceil(restMs / HOUR_MS);

  return hours < DAY_HOURS
    ? fillCounted(words.expiresInHours, hours, tag)
    : fillCounted(words.expiresInDays, Math.ceil(hours / DAY_HOURS), tag);
};

export const InviteView = ({ token, invite, language, languages, words }: InviteViewProps) => {
  const { title, titleWithoutName, line } = words.invite;
  const { recipientName: name } = invite;

  return (
    <SignInFrame
      language={language}
      languages={languages}
      words={words.frame}
      title={name === null ? titleWithoutName : fillWords(title, { name })}
      line={line}
      smallLine={restOfLifeOf(invite.expiresAt, words.invite, language.tag)}
    >
      <Stack spacing={3} sx={{ width: "100%" }}>
        <SetPasswordForm token={token} email={invite.email} words={words} language={language} />
      </Stack>
    </SignInFrame>
  );
};
