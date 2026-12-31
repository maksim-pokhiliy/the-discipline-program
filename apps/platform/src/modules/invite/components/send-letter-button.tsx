"use client";

import { useState } from "react";

import { Button } from "@mui/material";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

type SendLetterButtonProps = {
  token: string;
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

export const SendLetterButton = ({ token, onSent, onGone }: SendLetterButtonProps) => {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);

  const sendLetter = async () => {
    setIsSending(true);

    try {
      const { ok, status } = await askForLetter(token);

      if (ok) {
        onSent();
      } else if (status === GONE) {
        toast.error("This link cannot bring a new letter.");
        router.refresh();
        onGone();
      } else if (status === TOO_MANY_REQUESTS) {
        toast.error(
          "Three letters were sent in the last 24 hours. Use the newest one, or try again later.",
        );
      } else {
        toast.error("Could not send the letter. Please try again.");
      }
    } catch {
      toast.error("Could not send the letter. Please try again.");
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
      {isSending ? "Sending..." : "Send a new letter"}
    </Button>
  );
};
