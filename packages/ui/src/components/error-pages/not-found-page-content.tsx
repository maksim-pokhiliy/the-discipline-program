import { Button, Stack, Typography } from "@mui/material";

export type NotFoundPageContentProps = {
  title?: string;
  homeLabel?: string;
  homeHref?: string;
  lang?: string | undefined;
};

export const NotFoundPageContent = ({
  title = "Page not found",
  homeLabel = "Go home",
  homeHref = "/",
  lang,
}: NotFoundPageContentProps) => (
  <Stack lang={lang} alignItems="center" justifyContent="center" sx={{ minHeight: "60vh", py: 4 }}>
    <Typography variant="h2" color="text.muted">
      404
    </Typography>

    <Typography variant="h4" color="text.secondary" sx={{ mt: 2 }}>
      {title}
    </Typography>

    <Button variant="contained" href={homeHref} sx={{ mt: 4 }}>
      {homeLabel}
    </Button>
  </Stack>
);
