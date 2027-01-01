"use client";

import { type ReactNode } from "react";

import { Button, CircularProgress } from "@mui/material";

type FormSubmitButtonProps = {
  label: ReactNode;
  sendingLabel: ReactNode;
  isValid: boolean;
  isPending: boolean;
};

export const FormSubmitButton = ({
  label,
  sendingLabel,
  isValid,
  isPending,
}: FormSubmitButtonProps) => (
  <Button
    type="submit"
    variant="contained"
    size="large"
    fullWidth
    disabled={!isValid || isPending}
    startIcon={isPending ? <CircularProgress size={20} color="inherit" aria-hidden /> : null}
  >
    {isPending ? sendingLabel : label}
  </Button>
);
