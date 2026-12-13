import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { BadRequestError } from '../utils/errors.js';

interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (schemas.params) {
      const parsedParams = schemas.params.safeParse(req.params);
      if (!parsedParams.success) {
        return next(
          new BadRequestError(
            parsedParams.error.issues[0]?.message ?? 'Invalid URL parameters',
            parsedParams.error.flatten().fieldErrors,
            'VALIDATION_ERROR',
          ),
        );
      }
      req.validatedParams = parsedParams.data;
    }

    if (schemas.query) {
      const parsedQuery = schemas.query.safeParse(req.query);
      if (!parsedQuery.success) {
        return next(
          new BadRequestError(
            parsedQuery.error.issues[0]?.message ?? 'Invalid query parameters',
            parsedQuery.error.flatten().fieldErrors,
            'VALIDATION_ERROR',
          ),
        );
      }
      req.validatedQuery = parsedQuery.data;
    }

    if (schemas.body) {
      const parsedBody = schemas.body.safeParse(req.body);
      if (!parsedBody.success) {
        return next(
          new BadRequestError(
            parsedBody.error.issues[0]?.message ?? 'Invalid request payload',
            parsedBody.error.flatten().fieldErrors,
            'VALIDATION_ERROR',
          ),
        );
      }
      req.validatedBody = parsedBody.data;
    }

    next();
  };
}
