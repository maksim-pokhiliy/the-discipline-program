import { UserRole } from "@repo/contracts/iam/auth";

import { prisma } from "../../../db/client";
import { ROLE_TO_PRISMA_MAP } from "../../../mappers/iam";

export const readHeadCoach = async (): Promise<{ email: string; name: string | null } | null> => {
  const headCoach = await prisma.user.findFirst({
    where: { role: ROLE_TO_PRISMA_MAP[UserRole.HEAD_COACH] },
  });

  return headCoach?.email ? { email: headCoach.email, name: headCoach.name } : null;
};
