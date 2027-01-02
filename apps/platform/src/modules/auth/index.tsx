"use client";

import { Alert, Link, Stack } from "@mui/material";
import { useMutation } from "@tanstack/react-query";
import NextLink from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { validateCallbackUrl } from "@repo/auth";
import { getProviders, getSession, signIn } from "@repo/auth/client";
import {
  AUTH_CONSTANTS,
  FALLBACK_ROLE_HOME,
  ROLE_HOMES,
  type LoginFormData,
  UserRole,
} from "@repo/contracts/iam/auth";
import { fillCounted } from "@repo/shared";
import { LoginForm, type LoginFormWords } from "@repo/ui";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components/sign-in-frame";
import type { PageWords } from "@app/lib/words/words.types";

const WRONG_CREDENTIALS = "CredentialsSignin";
const PLATFORM_ALLOWED_ROLES = [UserRole.ATHLETE, UserRole.COACH, UserRole.HEAD_COACH] as const;
const { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = AUTH_CONSTANTS;

type LoginWords = Pick<PageWords, "frame" | "fields" | "login">;

type PlatformLoginPageProps = Pick<SignInFrameProps, "language" | "languages"> & {
  words: LoginWords;
  callbackUrl: string | null;
};

type SignInOutcome =
  | { refusal: "wrongCredentials" | "unreachable" }
  | { refusal: null; role: UserRole | null };

const signInWith = async ({ email, password }: LoginFormData): Promise<SignInOutcome> => {
  try {
    if ((await getProviders()) === null) {
      return { refusal: "unreachable" };
    }

    const result = await signIn("credentials", { email, password, redirect: false });

    if (result?.error) {
      return { refusal: result.error === WRONG_CREDENTIALS ? "wrongCredentials" : "unreachable" };
    }

    const session = result ? await getSession() : null;

    return session
      ? { refusal: null, role: session.user?.role ?? null }
      : { refusal: "unreachable" };
  } catch {
    return { refusal: "unreachable" };
  }
};

const formWordsOf = ({ fields, login }: LoginWords, tag: string): LoginFormWords => ({
  ...fields,
  submit: login.submit,
  submitting: login.submitting,
  emailInvalid: login.emailInvalid,
  passwordTooShort: fillCounted(login.passwordTooShort, MIN_PASSWORD_LENGTH, tag),
  passwordTooLong: fillCounted(login.passwordTooLong, MAX_PASSWORD_LENGTH, tag),
});

export const PlatformLoginPage = ({
  language,
  languages,
  words,
  callbackUrl,
}: PlatformLoginPageProps) => {
  const { frame, login } = words;
  const router = useRouter();
  const wayBack = validateCallbackUrl(callbackUrl, { allowedRoles: PLATFORM_ALLOWED_ROLES });

  const { mutate, data, reset, isPending } = useMutation({
    mutationFn: signInWith,
    networkMode: "always",
    onSuccess: (outcome) => {
      if (outcome.refusal !== null) {
        return;
      }

      toast.success(<span lang={language.code}>{login.welcomeBack}</span>);
      router.replace(wayBack ?? (outcome.role ? ROLE_HOMES[outcome.role] : FALLBACK_ROLE_HOME));
    },
  });

  return (
    <SignInFrame
      language={language}
      languages={languages}
      words={frame}
      title={frame.title}
      line={login.tagline}
    >
      <Stack spacing={3} sx={{ width: "100%" }}>
        {data?.refusal && (
          <Alert severity="error" closeText={login.closeAlert} onClose={reset}>
            {login[data.refusal]}
          </Alert>
        )}

        <LoginForm
          onSubmit={(credentials) => mutate(credentials)}
          isLoading={isPending}
          words={formWordsOf(words, language.tag)}
          noValidate
        />

        <Link
          component={NextLink}
          href="/forgot-password"
          variant="body2"
          color="text.secondary"
          textAlign="center"
        >
          {login.forgotPassword}
        </Link>
      </Stack>
    </SignInFrame>
  );
};
