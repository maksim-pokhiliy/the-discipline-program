"use client";

import { useEffect, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Stack, TextField } from "@mui/material";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { signIn } from "@repo/auth/client";
import {
  type ConsumeInviteResponse,
  consumeInviteResponseSchema,
} from "@repo/contracts/iam/invite-token";
import { detectBrowserTimezone, fillWords } from "@repo/shared";

import {
  type NewPasswordData,
  NewPasswordFields,
  newPasswordSchema,
} from "@app/lib/components/new-password-fields";
import type { PageLanguage, PageWords } from "@app/lib/words/words.types";

type SetPasswordFormProps = {
  token: string;
  email: string;
  words: Pick<PageWords, "fields" | "newPassword" | "invite">;
  language: PageLanguage;
};

const CONSUME_TIMEOUT_MS = 10_000;
const GONE = 410;

const parseConsumeResponse = async (response: Response): Promise<ConsumeInviteResponse> => {
  const payload: unknown = await response.json();

  return consumeInviteResponseSchema.parse(payload);
};

const consumeInvite = async (
  token: string,
  password: string,
  timezone: string | null,
): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), CONSUME_TIMEOUT_MS);

  try {
    return await fetch(`/api/invite/${token}/consume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password, ...(timezone !== null && { timezone }) }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
};

const useSetPassword = ({ token, email, words, language }: SetPasswordFormProps) => {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { invite, newPassword } = words;

  const setPassword = async (password: string, timezone: string | null) => {
    setIsSubmitting(true);

    try {
      const response = await consumeInvite(token, password, timezone);

      if (response.status === GONE) {
        toast.error(invite.gone);
        router.refresh();

        return;
      }

      if (!response.ok) {
        toast.error(invite.failed);

        return;
      }

      const { redirectTo } = await parseConsumeResponse(response);
      const signInResult = await signIn("credentials", { email, password, redirect: false });

      if (signInResult?.ok) {
        toast.success(<span lang={language.code}>{invite.welcome}</span>);
        router.replace(redirectTo);
        router.refresh();

        return;
      }

      toast.success(<span lang={language.code}>{invite.passwordSet}</span>);
      router.replace(`/login?email=${encodeURIComponent(email)}`);
    } catch {
      toast.error(newPassword.unexpected);
    } finally {
      setIsSubmitting(false);
    }
  };

  return { isSubmitting, setPassword };
};

export const SetPasswordForm = ({ token, email, words, language }: SetPasswordFormProps) => {
  const { fields, invite } = words;
  const { isSubmitting, setPassword } = useSetPassword({ token, email, words, language });
  const [timezone, setTimezone] = useState<string | null>(null);

  useEffect(() => {
    setTimezone(detectBrowserTimezone());
  }, []);

  const { register, handleSubmit, formState } = useForm<NewPasswordData>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });

  return (
    <Stack
      component="form"
      method="post"
      onSubmit={handleSubmit(({ password }) => setPassword(password, timezone))}
      spacing={3}
    >
      <TextField
        label={fields.email}
        value={email}
        fullWidth
        disabled
        type="email"
        helperText={timezone ? fillWords(invite.timezone, { timezone }) : undefined}
      />

      <NewPasswordFields
        register={register}
        errors={formState.errors}
        isDisabled={isSubmitting}
        words={words}
        tag={language.tag}
      />

      <Button type="submit" variant="contained" size="large" fullWidth disabled={isSubmitting}>
        {isSubmitting ? invite.submitting : invite.submit}
      </Button>
    </Stack>
  );
};
