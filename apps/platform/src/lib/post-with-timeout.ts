const TIMEOUT_MS = 10_000;

export const postWithTimeout = async (path: string, body?: object): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    return await fetch(path, {
      method: "POST",
      ...(body && {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
};
