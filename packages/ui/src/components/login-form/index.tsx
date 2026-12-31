"use client";

import { useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Stack, TextField } from "@mui/material";
import { type FieldErrors, useForm } from "react-hook-form";

import { type LoginFormData, loginFormSchema } from "@repo/contracts/iam/auth";

import { PasswordEye } from "./password-eye";

export { PasswordEye, type PasswordEyeProps } from "./password-eye";

export type LoginFormWords = {
  email: string;
  password: string;
  showPassword: string;
  hidePassword: string;
  submit: string;
  submitting: string;
  emailInvalid: string;
  passwordTooShort: string;
  passwordTooLong: string;
};

export type LoginFormProps = {
  onSubmit: (data: LoginFormData) => void;
  isLoading?: boolean;
  words?: LoginFormWords;
  noValidate?: boolean;
};

const ENGLISH_LABELS = {
  email: "Email",
  password: "Password",
  showPassword: "Show password",
  hidePassword: "Hide password",
  submit: "Sign In",
  submitting: "Signing in...",
};

const errorTextsOf = (
  { email, password }: FieldErrors<LoginFormData>,
  words: LoginFormWords | undefined,
) => {
  if (words === undefined) {
    return { email: email?.message, password: password?.message };
  }

  const passwordError =
    password?.type === "too_big" ? words.passwordTooLong : words.passwordTooShort;

  return { email: email && words.emailInvalid, password: password && passwordError };
};

export const LoginForm = ({
  onSubmit,
  isLoading = false,
  words,
  noValidate = false,
}: LoginFormProps) => {
  const [showPassword, setShowPassword] = useState(false);
  const { register, handleSubmit, formState } = useForm<LoginFormData>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: "", password: "" },
  });
  const labels = words ?? ENGLISH_LABELS;
  const errorTexts = errorTextsOf(formState.errors, words);
  const eye = (
    <PasswordEye
      isOpen={showPassword}
      label={showPassword ? labels.hidePassword : labels.showPassword}
      isDisabled={isLoading}
      onToggle={() => setShowPassword(!showPassword)}
    />
  );

  return (
    <Stack
      component="form"
      method="post"
      onSubmit={handleSubmit(onSubmit)}
      noValidate={noValidate}
      spacing={3}
    >
      <TextField
        label={labels.email}
        type="email"
        fullWidth
        disabled={isLoading}
        error={!!formState.errors.email}
        helperText={errorTexts.email}
        {...register("email")}
      />

      <TextField
        label={labels.password}
        type={showPassword ? "text" : "password"}
        fullWidth
        disabled={isLoading}
        error={!!formState.errors.password}
        helperText={errorTexts.password}
        {...register("password")}
        slotProps={{ input: { endAdornment: eye } }}
      />

      <Button type="submit" variant="contained" size="large" fullWidth disabled={isLoading}>
        {isLoading ? labels.submitting : labels.submit}
      </Button>
    </Stack>
  );
};
