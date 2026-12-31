"use client";

import { useState } from "react";

import { Button, Container, Divider, Stack, Typography } from "@mui/material";
import { alpha } from "@mui/material/styles";
import Link from "next/link";

import { Logo } from "@repo/ui";

import { type SignInFrameProps } from "@app/lib/components";
import { type PageWords } from "@app/lib/words/words.types";

import { SendLetterButton } from "../../components";
import { InviteInvalidView } from "../invite-invalid-view";

type LetterAgainViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  token: string;
  words: Pick<PageWords, "frame" | "letterAgain" | "inviteInvalid">;
};

const DEAD_LINK_WORDS = {
  title: "This link no longer works",
  line: "It may have expired, or a newer letter has replaced it.",
  text: "We can send you a new letter with a link to set your password.",
};

const SENT_WORDS = {
  title: "Check your inbox",
  line: "A new letter is on its way.",
  text: "Open the link in it to set your password. If the letter does not come, look in your spam folder.",
};

export const LetterAgainView = ({ token, language, languages, words }: LetterAgainViewProps) => {
  const [answer, setAnswer] = useState<"SENT" | "GONE" | null>(null);

  if (answer === "GONE") {
    return <InviteInvalidView language={language} languages={languages} words={words} />;
  }

  const isSent = answer === "SENT";
  const { title, line, text } = isSent ? SENT_WORDS : DEAD_LINK_WORDS;

  return (
    <Stack
      justifyContent="center"
      sx={{
        minHeight: "100dvh",
        background: (theme) =>
          `radial-gradient(ellipse at 50% 20%, ${alpha(theme.palette.primary.main, 0.08)}, transparent 70%)`,
      }}
    >
      <Container maxWidth="sm">
        <Stack spacing={5} alignItems="center">
          <Stack spacing={3} alignItems="center" aria-live="polite">
            <Logo priority />

            <Typography variant="h2" component="h1" textAlign="center">
              {title}
            </Typography>

            <Typography variant="h4" color="text.secondary" textAlign="center">
              {line}
            </Typography>

            <Divider
              sx={{
                width: (theme) => theme.spacing(8),
                borderColor: "primary.main",
              }}
            />

            <Typography variant="body1" color="text.secondary" textAlign="center">
              {text}
            </Typography>
          </Stack>

          {isSent ? (
            <Button
              component={Link}
              href="/login"
              variant="contained"
              size="large"
              fullWidth
              sx={{ maxWidth: (theme) => theme.spacing(48) }}
            >
              Go to login
            </Button>
          ) : (
            <SendLetterButton
              token={token}
              onSent={() => setAnswer("SENT")}
              onGone={() => setAnswer("GONE")}
            />
          )}
        </Stack>
      </Container>
    </Stack>
  );
};
