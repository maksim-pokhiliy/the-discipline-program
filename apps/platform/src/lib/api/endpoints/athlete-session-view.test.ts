import { describe, expect, it, vi } from "vitest";

import { ApiClient } from "@repo/api-client";

import { createAthleteSessionViewAPI } from "./athlete-session-view";

const SESSION_ID = "clz000000000000000000sess1";
const COMPLETED_AT = "2026-06-18T12:00:00.000Z";

const getWithBody = (body: unknown) => {
  const client = new ApiClient({ baseUrl: "" });

  vi.spyOn(client, "request").mockResolvedValue(body);

  return createAthleteSessionViewAPI(client).get(SESSION_ID);
};

const openBody = (completedAt: string | null) => ({
  access: "OPEN",
  session: {
    sessionId: SESSION_ID,
    planTitle: "Performance RX",
    position: "Week 3 · Day 4 · Performance RX",
    title: "Workout",
    dayOfWeek: "THURSDAY",
    dayOfMonth: 18,
    summary: "0 blocks",
    done: completedAt !== null,
    completedAt,
  },
  blocks: [],
});

describe("athleteSessionView.get", () => {
  it("passes a closed session through untouched", async () => {
    await expect(
      getWithBody({ access: "CLOSED", planTitle: "Performance RX" }),
    ).resolves.toStrictEqual({ access: "CLOSED", planTitle: "Performance RX" });
  });

  it("turns the completion of an open session into a date", async () => {
    const body = openBody(COMPLETED_AT);

    await expect(getWithBody(body)).resolves.toStrictEqual({
      ...body,
      session: { ...body.session, completedAt: new Date(COMPLETED_AT) },
    });
  });

  it("keeps an open session without a completion as it is", async () => {
    const body = openBody(null);

    await expect(getWithBody(body)).resolves.toStrictEqual(body);
  });
});
