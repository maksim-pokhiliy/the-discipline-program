"use client";

import { useState } from "react";

import { TextField } from "@mui/material";
import { type UseFormRegisterReturn } from "react-hook-form";

import { PasswordEye } from "@repo/ui";

import type { PageWords } from "../words/words.types";

type NewPasswordFieldProps = {
  field: UseFormRegisterReturn;
  label: string;
  words: Pick<PageWords["fields"], "showPassword" | "hidePassword">;
  isDisabled: boolean;
  hasError: boolean;
  helperText: string | undefined;
};

export const NewPasswordField = ({
  field,
  label,
  words,
  isDisabled,
  hasError,
  helperText,
}: NewPasswordFieldProps) => {
  const [isShown, setIsShown] = useState(false);

  return (
    <TextField
      label={label}
      type={isShown ? "text" : "password"}
      fullWidth
      autoComplete="new-password"
      disabled={isDisabled}
      error={hasError}
      helperText={helperText}
      {...field}
      slotProps={{
        input: {
          endAdornment: (
            <PasswordEye
              isOpen={isShown}
              label={isShown ? words.hidePassword : words.showPassword}
              isDisabled={isDisabled}
              onToggle={() => setIsShown((prev) => !prev)}
            />
          ),
        },
      }}
    />
  );
};
