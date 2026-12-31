"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Button, Stack, TextField } from "@mui/material";
import { useForm } from "react-hook-form";

import {
  type RequestPasswordResetRequest,
  requestPasswordResetRequestSchema,
} from "@repo/contracts/iam/password-reset";

import type { PageWords } from "@app/lib/words/words.types";

type ForgotPasswordData = Pick<RequestPasswordResetRequest, "email">;

type ForgotPasswordFormProps = {
  onSubmit: (data: ForgotPasswordData) => void;
  isLoading?: boolean;
  words: Pick<PageWords, "fields" | "forgotPassword">;
};

export const ForgotPasswordForm = ({
  onSubmit,
  isLoading = false,
  words: { fields, forgotPassword },
}: ForgotPasswordFormProps) => {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordData>({
    resolver: zodResolver(requestPasswordResetRequestSchema.pick({ email: true })),
    defaultValues: {
      email: "",
    },
  });

  return (
    <Stack component="form" method="post" onSubmit={handleSubmit(onSubmit)} noValidate spacing={3}>
      <TextField
        label={fields.email}
        type="email"
        autoComplete="email"
        fullWidth
        disabled={isLoading}
        error={!!errors.email}
        helperText={errors.email && forgotPassword.emailInvalid}
        {...register("email")}
      />

      <Button type="submit" variant="contained" size="large" fullWidth disabled={isLoading}>
        {isLoading ? forgotPassword.submitting : forgotPassword.submit}
      </Button>
    </Stack>
  );
};
