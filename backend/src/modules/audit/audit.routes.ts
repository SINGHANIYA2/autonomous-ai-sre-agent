import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRoles, ALL_ROLES } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { verifyTenantAuditChain } from './audit.service';

export const auditRouter = Router();

auditRouter.use(authenticate);

auditRouter.get('/', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const limit = Math.min(Number(req.query.limit ?? 50), 200);
    const logs = await prisma.auditLog.findMany({
      where: { tenantId: req.auth!.tenantId },
      orderBy: { sequence: 'desc' },
      take: limit,
    });
    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

auditRouter.get('/verify', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const result = await verifyTenantAuditChain(req.auth!.tenantId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});
