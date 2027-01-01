"use client";

import { type ReactNode } from "react";

import { Alert, Typography } from "@mui/material";

type FormErrorProps = {
  children: ReactNode;
};

export const FormError = ({ children }: FormErrorProps) => (
  <Alert severity="error">
    <Typography variant="body2">{children}</Typography>
  </Alert>
);
