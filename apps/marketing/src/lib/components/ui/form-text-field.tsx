"use client";

import { TextField } from "@mui/material";
import { type UseFormRegisterReturn } from "react-hook-form";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { limitedField } from "@app/lib/forms";
import { type LocalizedText, SiteText } from "@app/lib/site";

const MULTILINE_ROWS = 4;

type FormTextFieldProps = {
  field: UseFormRegisterReturn;
  maxLength: number;
  within: LocaleCode;
  label: LocalizedText;
  error?: LocalizedText | undefined;
  hint?: string | undefined;
  placeholder?: string | undefined;
  required?: boolean;
  multiline?: boolean;
  disabled: boolean;
};

export const FormTextField = ({
  field,
  maxLength,
  within,
  label,
  error,
  hint,
  placeholder = "",
  required = false,
  multiline = false,
  disabled,
}: FormTextFieldProps) => (
  <TextField
    label={<SiteText word={label} within={within} />}
    placeholder={placeholder}
    required={required}
    fullWidth
    disabled={disabled}
    error={error !== undefined}
    helperText={error ? <SiteText word={error} within={within} /> : hint}
    slotProps={{ htmlInput: { maxLength } }}
    {...(multiline && { multiline, rows: MULTILINE_ROWS })}
    {...limitedField(field, maxLength)}
  />
);
