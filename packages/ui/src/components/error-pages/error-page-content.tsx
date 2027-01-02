"use client";

import { Button, Stack, Typography } from "@mui/material";

export type ErrorPageContentProps = {
  error: Error & { digest?: string };
  reset: () => void;
  glyph?: string;
  title?: string;
  errorIdLabel?: string;
  retryLabel?: string;
  homeLabel?: string;
  homeHref?: string;
  lang?: string | undefined;
};

export const ErrorPageContent = ({
  error,
  reset,
  glyph = "Error",
  title = "Something went wrong",
  errorIdLabel = "Error ID:",
  retryLabel = "Try again",
  homeLabel = "Go home",
  homeHref = "/",
  lang,
}: ErrorPageContentProps) => (
  <Stack lang={lang} alignItems="center" justifyContent="center" sx={{ minHeight: "60vh", py: 4 }}>
    <Typography variant="h2" color="error.main">
      {glyph}
    </Typography>

    <Typography variant="h4" color="text.secondary" sx={{ mt: 2 }}>
      {title}
    </Typography>

    {error.digest && (
      <Typography variant="caption" color="text.muted" sx={{ mt: 1 }}>
        {errorIdLabel} {error.digest}
      </Typography>
    )}

    <Stack direction="row" spacing={2} sx={{ mt: 4 }}>
      <Button variant="contained" onClick={reset}>
        {retryLabel}
      </Button>

      <Button variant="outlined" href={homeHref}>
        {homeLabel}
      </Button>
    </Stack>
  </Stack>
);
