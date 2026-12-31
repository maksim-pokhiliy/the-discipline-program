"use client";

import { useState } from "react";

import { Button, Stack, Typography } from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import NextLink from "next/link";
import { toast } from "sonner";

import { type RequestPasswordResetRequest } from "@repo/contracts/iam/password-reset";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components";
import type { PageWords } from "@app/lib/words/words.types";

import { ForgotPasswordForm } from "../../components";

type ForgotPasswordViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  words: Pick<PageWords, "frame" | "fields" | "forgotPassword">;
};

const askForLetter = async (request: RequestPasswordResetRequest): Promise<void> => {
  const response = await fetch("/api/auth/password-reset/request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw new Error("Request failed");
  }
};

export const ForgotPasswordView = ({ language, languages, words }: ForgotPasswordViewProps) => {
  const { frame, forgotPassword } = words;
  const [isSubmitted, setIsSubmitted] = useState(false);

  const requestMutation = useMutation({
    mutationFn: askForLetter,
    networkMode: "always",
    onSuccess: () => {
      setIsSubmitted(true);
    },
    onError: () => {
      toast.error(forgotPassword.failed);
    },
  });

  return (
    <SignInFrame
      language={language}
      languages={languages}
      words={frame}
      title={forgotPassword.title}
      line={forgotPassword.line}
    >
      <Stack spacing={3} sx={{ width: "100%" }}>
        {isSubmitted ? (
          <Stack spacing={3} alignItems="center">
            <Typography variant="body1" color="text.secondary" textAlign="center">
              {forgotPassword.sent}
            </Typography>

            <Button
              component={NextLink}
              href="/login"
              variant="contained"
              size="large"
              fullWidth
              sx={{ textAlign: "center" }}
            >
              {forgotPassword.toLogin}
            </Button>
          </Stack>
        ) : (
          <ForgotPasswordForm
            onSubmit={({ email }) => requestMutation.mutate({ email, language: language.code })}
            isLoading={requestMutation.isPending}
            words={words}
          />
        )}
      </Stack>
    </SignInFrame>
  );
};
