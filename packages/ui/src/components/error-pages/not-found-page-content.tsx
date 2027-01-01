import { Button, Stack, Typography } from "@mui/material";

export type NotFoundPageContentProps = {
  title?: string;
  homeLabel?: string;
  homeHref?: string;
  lang?: string | undefined;
};

export const NotFoundPageContent = ({ homeLabel = "Go home" }: NotFoundPageContentProps) => (
  <Stack alignItems="center" justifyContent="center" sx={{ minHeight: "60vh", py: 4 }}>
    <Typography variant="h2" color="text.muted">
      404
    </Typography>

    <Typography variant="h4" color="text.secondary" sx={{ mt: 2 }}>
      Page not found
    </Typography>

    <Button variant="contained" href="/" sx={{ mt: 4 }}>
      {homeLabel}
    </Button>
  </Stack>
);
