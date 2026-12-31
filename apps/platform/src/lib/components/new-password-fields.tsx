"use client";

import { type FieldErrors, type UseFormRegister } from "react-hook-form";
import { z } from "zod";

import { AUTH_CONSTANTS } from "@repo/contracts/iam/auth";
import { fillCounted } from "@repo/shared";

import type { PageWords } from "../words/words.types";

import { NewPasswordField } from "./new-password-field";

const { MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = AUTH_CONSTANTS;

export const newPasswordSchema = z
  .object({
    password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, { path: ["confirmPassword"] });

export type NewPasswordData = z.infer<typeof newPasswordSchema>;

export type NewPasswordFieldsProps = {
  register: UseFormRegister<NewPasswordData>;
  errors: FieldErrors<NewPasswordData>;
  isDisabled: boolean;
  words: Pick<PageWords, "fields" | "newPassword">;
  tag: string;
};

const passwordTextOf = (
  error: FieldErrors<NewPasswordData>["password"],
  { hint, tooShort, tooLong }: PageWords["newPassword"],
  tag: string,
): string => {
  if (!error) {
    return fillCounted(hint, MIN_PASSWORD_LENGTH, tag);
  }

  return error.type === "too_big"
    ? fillCounted(tooLong, MAX_PASSWORD_LENGTH, tag)
    : fillCounted(tooShort, MIN_PASSWORD_LENGTH, tag);
};

export const NewPasswordFields = ({
  register,
  errors,
  isDisabled,
  words: { fields, newPassword },
  tag,
}: NewPasswordFieldsProps) => (
  <>
    <NewPasswordField
      field={register("password")}
      label={fields.password}
      words={fields}
      isDisabled={isDisabled}
      hasError={!!errors.password}
      helperText={passwordTextOf(errors.password, newPassword, tag)}
    />

    <NewPasswordField
      field={register("confirmPassword")}
      label={newPassword.confirm}
      words={fields}
      isDisabled={isDisabled}
      hasError={!!errors.confirmPassword}
      helperText={errors.confirmPassword && newPassword.mismatch}
    />
  </>
);
