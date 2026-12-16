import { Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { ForbiddenError, UnauthorizedError } from '../shared/errors';

export const ALL_ROLES: Role[] = ['ADMIN', 'SRE_ENGINEER', 'APPROVER', 'VIEWER'];

export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError('Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.auth.role)) {
      next(
        new ForbiddenError(
          `Role "${req.auth.role}" is not permitted to perform this action`
        )
      );
      return;
    }

    next();
  };
}
