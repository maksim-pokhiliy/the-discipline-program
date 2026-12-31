"use client";

import { useState } from "react";

import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import { IconButton, InputAdornment, TextField } from "@mui/material";
import { type UseFormRegisterReturn } from "react-hook-form";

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
            <InputAdornment position="end">
              <IconButton
                size="large"
                onClick={() => setIsShown((prev) => !prev)}
                edge="end"
                disabled={isDisabled}
                aria-label={isShown ? words.hidePassword : words.showPassword}
              >
                {isShown ? <VisibilityOff /> : <Visibility />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
};
