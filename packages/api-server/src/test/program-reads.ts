import { vi } from "vitest";

import { prisma } from "../db/client";

export const recordProgramReads = (): (() => Promise<string>) => {
  const reads = [
    vi.spyOn(prisma.planEnrollment, "findMany"),
    vi.spyOn(prisma.planEnrollment, "findFirst"),
    vi.spyOn(prisma.planEnrollment, "findUnique"),
    vi.spyOn(prisma.trainingPlan, "findMany"),
    vi.spyOn(prisma.trainingPlan, "findFirst"),
    vi.spyOn(prisma.trainingPlan, "findUnique"),
    vi.spyOn(prisma.week, "findMany"),
    vi.spyOn(prisma.week, "findFirst"),
    vi.spyOn(prisma.week, "findUnique"),
    vi.spyOn(prisma.day, "findMany"),
    vi.spyOn(prisma.day, "findFirst"),
    vi.spyOn(prisma.day, "findUnique"),
    vi.spyOn(prisma.session, "findMany"),
    vi.spyOn(prisma.session, "findFirst"),
    vi.spyOn(prisma.session, "findUnique"),
    vi.spyOn(prisma.block, "findMany"),
    vi.spyOn(prisma.schema, "findMany"),
    vi.spyOn(prisma.schemaRow, "findMany"),
  ];

  return async () => {
    const rows: unknown[] = await Promise.all(
      reads.flatMap((read) => read.mock.results.map((result): unknown => result.value)),
    );

    return JSON.stringify(rows);
  };
};
