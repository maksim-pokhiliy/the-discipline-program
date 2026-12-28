import { Prisma } from "@prisma/client";
import { ZodError } from "zod";

import {
  AppError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  ServiceUnavailableError,
} from "@repo/errors";

const LOCK_NOT_AVAILABLE = "55P03";

const isLockWaitCut = (error: unknown): boolean => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === "P2010" && error.meta?.code === LOCK_NOT_AVAILABLE;
  }

  return (
    error instanceof Prisma.PrismaClientUnknownRequestError &&
    error.message.includes(`code: "${LOCK_NOT_AVAILABLE}"`)
  );
};

export const handlePrismaError = (
  error: unknown,
  context: { entity: string; field?: string },
): never => {
  if (error instanceof AppError) {
    throw error;
  }

  if (isLockWaitCut(error)) {
    throw new ServiceUnavailableError(`${context.entity} operation timed out, please retry`);
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = error.meta?.target;
      const field = Array.isArray(target) ? target[0] : context.field;

      throw new ConflictError(`${context.entity} with this ${field || "value"} already exists`, {
        field: field || "unknown",
      });
    }

    if (error.code === "P2003") {
      const field = (error.meta?.field_name as string) || context.field;

      throw new BadRequestError(`Referenced ${context.entity} does not exist`, {
        field: field || "unknown",
      });
    }

    if (error.code === "P2011") {
      const constraint = error.meta?.constraint;
      const field = Array.isArray(constraint) ? constraint[0] : context.field;

      throw new BadRequestError(`Required field is missing for ${context.entity}`, {
        field: field || "unknown",
      });
    }

    if (error.code === "P2025") {
      throw new NotFoundError(`${context.entity} not found`);
    }

    if (error.code === "P2034") {
      throw new ConflictError(`${context.entity} was modified concurrently, please retry`);
    }

    if (error.code === "P2028") {
      throw new ServiceUnavailableError(`${context.entity} operation timed out, please retry`);
    }
  }

  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    throw new InternalServerError(`Database operation failed for ${context.entity}`);
  }

  if (error instanceof ZodError) {
    throw new InternalServerError(`${context.entity} content failed schema validation`, {
      kind: "DbCorruption",
      entity: context.entity,
      issues: error.errors.map((e) => ({
        path: e.path.join("."),
        message: e.message,
        code: e.code,
      })),
    });
  }

  throw new InternalServerError(`Database operation failed for ${context.entity}`);
};

export const withMappedErrors = async <T>(query: Promise<T>, entity: string): Promise<T> => {
  try {
    return await query;
  } catch (error) {
    return handlePrismaError(error, { entity });
  }
};
