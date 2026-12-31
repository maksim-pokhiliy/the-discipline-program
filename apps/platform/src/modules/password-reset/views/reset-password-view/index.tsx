"use client";

import { Stack } from "@mui/material";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components/sign-in-frame";
import type { PageWords } from "@app/lib/words/words.types";

import { ResetPasswordForm } from "../../components";

type ResetPasswordViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  token: string;
  email: string;
  words: Pick<PageWords, "frame" | "fields" | "newPassword" | "resetPassword">;
};

export const ResetPasswordView = ({
  token,
  email,
  language,
  languages,
  words,
}: ResetPasswordViewProps) => (
  <SignInFrame
    language={language}
    languages={languages}
    words={words.frame}
    title={words.resetPassword.title}
    line={words.resetPassword.line}
  >
    <Stack spacing={3} sx={{ width: "100%" }}>
      <ResetPasswordForm token={token} email={email} words={words} language={language} />
    </Stack>
  </SignInFrame>
);
