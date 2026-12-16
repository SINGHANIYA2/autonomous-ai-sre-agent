import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireRoles, ALL_ROLES } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { ConflictError } from '../../shared/errors';
import { appendAuditLog } from '../audit/audit.service';

export const usersRouter = Router();

usersRouter.use(authenticate);

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(100),
  password: z.string().min(8).max(128),
  role: z.nativeEnum(Role),
});

usersRouter.get('/', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      where: { tenantId: req.auth!.tenantId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

usersRouter.post('/', requireRoles('ADMIN'), async (req, res, next) => {
  try {
    const body = createUserSchema.parse(req.body);
    const email = body.email.toLowerCase();

    const existing = await prisma.user.findUnique({
      where: { tenantId_email: { tenantId: req.auth!.tenantId, email } },
    });
    if (existing) {
      throw new ConflictError(`User "${email}" already exists in this tenant`);
    }

    const passwordHash = await bcrypt.hash(body.password, 12);
    const user = await prisma.user.create({
      data: {
        tenantId: req.auth!.tenantId,
        email,
        fullName: body.fullName,
        passwordHash,
        role: body.role,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await appendAuditLog({
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'USER_CREATED',
      resourceType: 'User',
      resourceId: user.id,
      payloadJson: { email: user.email, role: user.role },
    });

    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});
