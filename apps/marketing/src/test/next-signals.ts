import { z } from "zod";

const signalSchema = z.object({ digest: z.string() });

const digestOf = (error: unknown): string | null => {
  const parsed = signalSchema.safeParse(error);

  return parsed.success ? parsed.data.digest : null;
};

export const failureOf = async (operation: () => Promise<unknown>): Promise<unknown> => {
  try {
    await operation();
  } catch (error) {
    return error;
  }

  throw new Error("the operation did not fail");
};

export const isNotFoundSignal = (error: unknown): boolean =>
  digestOf(error) === "NEXT_HTTP_ERROR_FALLBACK;404";
