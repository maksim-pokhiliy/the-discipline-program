import { Divider, Stack, Typography } from "@mui/material";

import { Logo } from "@repo/ui";

type FrameHeaderProps = {
  title: string;
  line?: string | undefined;
  text?: string | undefined;
  smallLine?: string | undefined;
  isLive: boolean;
};

export const FrameHeader = ({ title, line, text, smallLine, isLive }: FrameHeaderProps) => (
  <Stack spacing={3} alignItems="center" {...(isLive && { "aria-live": "polite" })}>
    <Logo priority />

    <Typography variant="h2" component="h1" textAlign="center" sx={{ overflowWrap: "anywhere" }}>
      {title}
    </Typography>

    {line !== undefined && (
      <Typography variant="h4" color="text.secondary" textAlign="center">
        {line}
      </Typography>
    )}

    <Divider sx={{ width: (theme) => theme.spacing(8), borderColor: "primary.main" }} />

    {text !== undefined && (
      <Typography variant="body1" color="text.secondary" textAlign="center">
        {text}
      </Typography>
    )}

    {smallLine !== undefined && (
      <Typography variant="body2" color="text.secondary" textAlign="center">
        {smallLine}
      </Typography>
    )}
  </Stack>
);
