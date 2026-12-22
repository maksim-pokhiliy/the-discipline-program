import { type ReactElement } from "react";

import { Box, Stack } from "@mui/material";

import { PageHeader } from "@repo/ui";

import { SubscriptionWall } from "@app/lib/components";

import { CONTENT_SECTION_GAP, SESSION_BACK_HREF } from "../utils/athlete-session.constants";
import { sessionColumnPadding } from "../utils/session-column-padding";

export type ClosedSessionProps = {
  planTitle: string;
};

export const ClosedSession = ({ planTitle }: ClosedSessionProps): ReactElement => (
  <Box
    sx={(theme) => ({
      height: "100%",
      width: "100%",
      overflowY: "auto",
      ...sessionColumnPadding(theme),
    })}
  >
    <Stack spacing={CONTENT_SECTION_GAP}>
      <PageHeader backHref={SESSION_BACK_HREF} title={planTitle} />
      <SubscriptionWall />
    </Stack>
  </Box>
);
