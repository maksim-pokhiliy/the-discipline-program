"use client";

import { Button, Link, Stack } from "@mui/material";
import NextLink from "next/link";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components/sign-in-frame";
import type { PageWords } from "@app/lib/words/words.types";

type ResetPasswordInvalidViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  words: Pick<PageWords, "frame" | "resetInvalid">;
};

export const ResetPasswordInvalidView = ({
  language,
  languages,
  words: { frame, resetInvalid },
}: ResetPasswordInvalidViewProps) => (
  <SignInFrame
    language={language}
    languages={languages}
    words={frame}
    title={resetInvalid.title}
    line={resetInvalid.line}
    text={resetInvalid.text}
  >
    <Stack spacing={2} alignItems="center" sx={{ width: "100%" }}>
      <Button
        component={NextLink}
        href="/forgot-password"
        variant="contained"
        size="large"
        fullWidth
        sx={{ maxWidth: (theme) => theme.spacing(48), textAlign: "center" }}
      >
        {resetInvalid.requestNew}
      </Button>

      <Link
        component={NextLink}
        href="/login"
        variant="body2"
        color="text.secondary"
        textAlign="center"
      >
        {resetInvalid.toLogin}
      </Link>
    </Stack>
  </SignInFrame>
);
