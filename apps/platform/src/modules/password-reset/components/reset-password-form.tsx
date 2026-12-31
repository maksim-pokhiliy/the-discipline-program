"use client";

import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Stack, TextField } from "@mui/material";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import {
  type ConsumePasswordResetResponse,
  consumePasswordResetResponseSchema,
} from "@repo/contracts/iam/password-reset";

import {
  type NewPasswordData,
  NewPasswordFields,
  newPasswordSchema,
} from "@app/lib/components/new-password-fields";
import type { PageLanguage, PageWords } from "@app/lib/words/words.types";

type ResetPasswordFormProps = {
  token: string;
  email: string;
  words: Pick<PageWords, "fields" | "newPassword" | "resetPassword">;
  language: PageLanguage;
};

const CONSUME_TIMEOUT_MS = 10_000;
const GONE = 410;

const parseConsumeResponse = async (response: Response): Promise<ConsumePasswordResetResponse> => {
  const payload: unknown = await response.json();

  return consumePasswordResetResponseSchema.parse(payload);
};

const consumeReset = async (token: string, password: string): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CONSUME_TIMEOUT_MS);

  try {
    return await fetch(`/api/auth/password-reset/${token}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
};

const useResetPassword = ({ token, email, words, language }: ResetPasswordFormProps) => {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { resetPassword, newPassword } = words;

  const updatePassword = async ({ password }: NewPasswordData) => {
    setIsSubmitting(true);

    try {
      const response = await consumeReset(token, password);

      if (response.status === GONE) {
        toast.error(resetPassword.gone);
        router.refresh();

        return;
      }

      if (!response.ok) {
        toast.error(resetPassword.failed);

        return;
      }

      await parseConsumeResponse(response);

      toast.success(<span lang={language.code}>{resetPassword.updated}</span>);
      router.replace(`/login?email=${encodeURIComponent(email)}`);
    } catch {
      toast.error(newPassword.unexpected);
    } finally {
      setIsSubmitting(false);
    }
  };

  return { isSubmitting, updatePassword };
};

export const ResetPasswordForm = ({ token, email, words, language }: ResetPasswordFormProps) => {
  const { fields, resetPassword } = words;
  const { isSubmitting, updatePassword } = useResetPassword({ token, email, words, language });
  const { register, handleSubmit, formState } = useForm<NewPasswordData>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  return (
    <Stack component="form" method="post" onSubmit={handleSubmit(updatePassword)} spacing={3}>
      <TextField label={fields.email} value={email} fullWidth disabled type="email" />

      <NewPasswordFields
        register={register}
        errors={formState.errors}
        isDisabled={isSubmitting}
        words={words}
        tag={language.tag}
      />

      <Button type="submit" variant="contained" size="large" fullWidth disabled={isSubmitting}>
        {isSubmitting ? resetPassword.submitting : resetPassword.submit}
      </Button>
    </Stack>
  );
};
