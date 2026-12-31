"use client";

import { useState } from "react";

import { Button } from "@mui/material";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import type { PageWords } from "@app/lib/words/words.types";

type SendLetterButtonProps = {
  token: string;
  words: PageWords["letterAgain"];
  onSent: () => void;
  onGone: () => void;
};

const SEND_TIMEOUT_MS = 10_000;
const GONE = 410;
const TOO_MANY_REQUESTS = 429;

const askForLetter = async (token: string): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);

  try {
    return await fetch(`/api/invite/${token}/letter`, {
      method: "POST",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
};

export const SendLetterButton = ({ token, words, onSent, onGone }: SendLetterButtonProps) => {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);

  const sendLetter = async () => {
    setIsSending(true);

    try {
      const { ok, status } = await askForLetter(token);

      if (ok) {
        onSent();
      } else if (status === GONE) {
        toast.error(words.gone);
        router.refresh();
        onGone();
      } else if (status === TOO_MANY_REQUESTS) {
        toast.error(words.tooMany);
      } else {
        toast.error(words.failed);
      }
    } catch {
      toast.error(words.failed);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Button
      onClick={sendLetter}
      variant="contained"
      size="large"
      fullWidth
      disabled={isSending}
      sx={{ maxWidth: (theme) => theme.spacing(48) }}
    >
      {isSending ? words.sending : words.send}
    </Button>
  );
};
