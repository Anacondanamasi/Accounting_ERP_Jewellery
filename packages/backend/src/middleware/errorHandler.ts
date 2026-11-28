import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { logger } from "../lib/logger";

export const notFoundHandler = (_req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: { code: "NOT_FOUND", message: "Requested resource was not found" },
  });
};

export const errorHandler = (
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (error instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: "Validation failed", details: error.issues },
    });
  }

  const errAny = error as any;
  if (
    errAny?.name === "PrismaClientInitializationError" ||
    String(errAny?.code || "").startsWith("P10")
  ) {
    logger.error("Database connectivity error", { code: errAny?.code, message: errAny?.message });
    return res.status(503).json({
      success: false,
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Unable to connect to the database. Please verify database status and connection settings.",
      },
    });
  }

  logger.error("Unhandled error", { error });
  return res.status(500).json({
    success: false,
    error: { code: "INTERNAL_SERVER_ERROR", message: "Something went wrong" },
  });
};
