"use client";

import { type ReactNode } from "react";

import { Button, Stack, Typography } from "@mui/material";

type FormSuccessProps = {
  title: ReactNode;
  message: ReactNode;
  sendAnotherLabel: ReactNode;
  onSendAnother: () => void;
};

export const FormSuccess = ({
  title,
  message,
  sendAnotherLabel,
  onSendAnother,
}: FormSuccessProps) => (
  <Stack role="status" spacing={3} alignItems="center" sx={{ textAlign: "center" }}>
    <Typography variant="h2" component="h2">
      {title}
    </Typography>

    <Typography variant="h4" color="text.secondary">
      {message}
    </Typography>

    <Button variant="contained" size="large" onClick={onSendAnother}>
      {sendAnotherLabel}
    </Button>
  </Stack>
);
