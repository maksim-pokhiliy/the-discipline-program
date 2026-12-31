"use client";

import { useState } from "react";

import { Button } from "@mui/material";
import Link from "next/link";

import { SignInFrame, type SignInFrameProps } from "@app/lib/components/sign-in-frame";
import type { PageWords } from "@app/lib/words/words.types";

import { SendLetterButton } from "../../components";
import { InviteInvalidView } from "../invite-invalid-view";

type LetterAgainViewProps = Pick<SignInFrameProps, "language" | "languages"> & {
  token: string;
  words: Pick<PageWords, "frame" | "letterAgain" | "inviteInvalid">;
};

export const LetterAgainView = ({ token, language, languages, words }: LetterAgainViewProps) => {
  const [answer, setAnswer] = useState<"SENT" | "GONE" | null>(null);
  const { frame, letterAgain } = words;

  if (answer === "GONE") {
    return <InviteInvalidView language={language} languages={languages} words={words} />;
  }

  const isSent = answer === "SENT";

  return (
    <SignInFrame
      language={language}
      languages={languages}
      words={frame}
      title={isSent ? letterAgain.sentTitle : letterAgain.title}
      line={isSent ? letterAgain.sentLine : letterAgain.line}
      text={isSent ? letterAgain.sentText : letterAgain.text}
      isLive
    >
      {isSent ? (
        <Button
          component={Link}
          href="/login"
          variant="contained"
          size="large"
          fullWidth
          sx={{ maxWidth: (theme) => theme.spacing(48), textAlign: "center" }}
        >
          {letterAgain.toLogin}
        </Button>
      ) : (
        <SendLetterButton
          token={token}
          words={letterAgain}
          onSent={() => setAnswer("SENT")}
          onGone={() => setAnswer("GONE")}
        />
      )}
    </SignInFrame>
  );
};
