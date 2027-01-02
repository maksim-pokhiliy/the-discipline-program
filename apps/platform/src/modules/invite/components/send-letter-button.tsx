"use client";

import { useState } from "react";

import { Button } from "@mui/material";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { postWithTimeout } from "@app/lib/post-with-timeout";
import type { PageWords } from "@app/lib/words/words.types";

type SendLetterButtonProps = {
  token: string;
  words: PageWords["letterAgain"];
  onSent: () => void;
  onGone: () => void;
};

const GONE = 410;
const TOO_MANY_REQUESTS = 429;

const askForLetter = (token: string): Promise<Response> =>
  postWithTimeout(`/api/invite/${token}/letter`);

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
