import { Prisma } from "@prisma/client";

const NO_ANSWER_FROM_THE_SERVER = "P1001";

export const lostConnection = (): Prisma.PrismaClientInitializationError =>
  new Prisma.PrismaClientInitializationError(
    "Can't reach database server",
    Prisma.prismaVersion.client,
    NO_ANSWER_FROM_THE_SERVER,
  );
