import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { getEnvConfig } from '../config/env.js';
import { AppError } from '../utils/errors.js';

interface MongoDuplicateError extends Error {
  code?: number;
  keyPattern?: Record<string, unknown>;
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Cannot ${req.method} ${req.originalUrl}`,
    },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof Error && err.name === 'MulterError') {
    res.status(400).json({
      success: false,
      error: {
        code: 'UPLOAD_ERROR',
        message: err.message,
      },
    });
    return;
  }

  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'DATABASE_VALIDATION_ERROR',
        message: 'Database validation failed',
        details: Object.keys(err.errors),
      },
    });
    return;
  }

  const mongoErr = err as MongoDuplicateError;
  if (mongoErr && typeof mongoErr === 'object' && mongoErr.code === 11000) {
    const duplicateFields = mongoErr.keyPattern ? Object.keys(mongoErr.keyPattern) : ['field'];
    const fieldName = duplicateFields[0] ?? 'field';
    res.status(409).json({
      success: false,
      error: {
        code: 'DUPLICATE_RECORD',
        message: `A record with this ${fieldName} already exists`,
      },
    });
    return;
  }

  const isDev = getEnvConfig().nodeEnv === 'development';
  const message = err instanceof Error ? err.message : 'Internal server error';
  if (isDev) {
    console.error('[ErrorHandler]', message);
  }

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected internal error occurred',
    },
  });
}
