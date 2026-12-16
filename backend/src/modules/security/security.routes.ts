import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { env } from '../../config/env';
import { reEncryptSecret } from '../../shared/crypto';
import { appendAuditLog } from '../audit/audit.service';

export const securityRouter = Router();

securityRouter.use(authenticate);

securityRouter.post('/rotate-keys', requireRoles('ADMIN'), async (req, res, next) => {
  try {
    const integrations = await prisma.integration.findMany({
      where: {
        tenantId: req.auth!.tenantId,
        encryptedCredentials: { not: null },
        keyVersion: { not: env.ACTIVE_KEY_VERSION },
      },
    });

    let rotatedCount = 0;
    for (const item of integrations) {
      if (!item.encryptedCredentials || !item.keyVersion) continue;
      const rotated = reEncryptSecret(
        item.encryptedCredentials,
        item.keyVersion,
        env.ACTIVE_KEY_VERSION,
        env.encryptionKeys
      );
      await prisma.integration.update({
        where: { id: item.id },
        data: {
          encryptedCredentials: rotated.ciphertext,
          keyVersion: rotated.keyVersion,
        },
      });
      rotatedCount++;
    }

    await appendAuditLog({
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'ENCRYPTION_KEYS_ROTATED',
      resourceType: 'Tenant',
      resourceId: req.auth!.tenantId,
      payloadJson: {
        targetKeyVersion: env.ACTIVE_KEY_VERSION,
        rotatedCount,
      },
    });

    res.json({
      activeKeyVersion: env.ACTIVE_KEY_VERSION,
      rotatedCount,
    });
  } catch (err) {
    next(err);
  }
});
