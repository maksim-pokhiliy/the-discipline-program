"use client";

import { Button } from "@mui/material";
import Link from "next/link";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components/sign-in-frame";
import type { PageWords } from "@app/lib/words/words.types";

type InviteInvalidViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  words: Pick<PageWords, "frame" | "inviteInvalid">;
};

export const InviteInvalidView = ({
  language,
  languages,
  words: { frame, inviteInvalid },
}: InviteInvalidViewProps) => (
  <SignInFrame
    language={language}
    languages={languages}
    words={frame}
    title={inviteInvalid.title}
    line={inviteInvalid.line}
    text={inviteInvalid.text}
  >
    <Button
      component={Link}
      href="/login"
      variant="contained"
      size="large"
      fullWidth
      sx={{ maxWidth: (theme) => theme.spacing(48), textAlign: "center" }}
    >
      {inviteInvalid.toLogin}
    </Button>
  </SignInFrame>
);
