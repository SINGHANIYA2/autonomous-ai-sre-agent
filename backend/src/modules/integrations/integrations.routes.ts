import { Router } from 'express';
import { IntegrationType } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireRoles, ALL_ROLES } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { env } from '../../config/env';
import { encryptSecret, decryptSecret } from '../../shared/crypto';
import { validateIntegrationUrl, safeProbeEndpoint } from '../../shared/ssrf';
import { NotFoundError } from '../../shared/errors';
import { appendAuditLog } from '../audit/audit.service';

export const integrationsRouter = Router();

integrationsRouter.use(authenticate);

const createIntegrationSchema = z.object({
  name: z.string().min(2).max(100),
  type: z.nativeEnum(IntegrationType),
  endpointUrl: z.string().url(),
  bearerToken: z.string().min(1).optional(),
  apiKey: z.string().min(1).optional(),
});

integrationsRouter.get('/applications/:appId/integrations', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const app = await prisma.application.findFirst({
      where: { id: req.params.appId, tenantId: req.auth!.tenantId },
    });
    if (!app) {
      throw new NotFoundError('Application not found');
    }

    const integrations = await prisma.integration.findMany({
      where: { applicationId: app.id, tenantId: req.auth!.tenantId },
      select: {
        id: true,
        name: true,
        type: true,
        endpointUrl: true,
        keyVersion: true,
        isReadOnly: true,
        status: true,
        lastCheckedAt: true,
        lastError: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ integrations });
  } catch (err) {
    next(err);
  }
});

integrationsRouter.post(
  '/applications/:appId/integrations',
  requireRoles('ADMIN', 'SRE_ENGINEER'),
  async (req, res, next) => {
    try {
      const body = createIntegrationSchema.parse(req.body);

      const app = await prisma.application.findFirst({
        where: { id: req.params.appId, tenantId: req.auth!.tenantId },
      });
      if (!app) {
        throw new NotFoundError('Application not found');
      }

      await validateIntegrationUrl(body.endpointUrl, {
        allowedLocalHosts: env.ssrfAllowedLocalHosts,
      });

      let encryptedCredentials: string | null = null;
      let keyVersion: string | null = null;
      if (body.bearerToken || body.apiKey) {
        const secretPayload = JSON.stringify({
          bearerToken: body.bearerToken,
          apiKey: body.apiKey,
        });
        const encrypted = encryptSecret(
          secretPayload,
          env.encryptionKeys,
          env.ACTIVE_KEY_VERSION
        );
        encryptedCredentials = encrypted.ciphertext;
        keyVersion = encrypted.keyVersion;
      }

      const integration = await prisma.integration.create({
        data: {
          tenantId: req.auth!.tenantId,
          applicationId: app.id,
          name: body.name,
          type: body.type,
          endpointUrl: body.endpointUrl,
          encryptedCredentials,
          keyVersion,
          isReadOnly: true,
          status: 'PENDING',
        },
        select: {
          id: true,
          name: true,
          type: true,
          endpointUrl: true,
          keyVersion: true,
          isReadOnly: true,
          status: true,
          createdAt: true,
        },
      });

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'INTEGRATION_CREATED',
        resourceType: 'Integration',
        resourceId: integration.id,
        payloadJson: {
          applicationId: app.id,
          type: integration.type,
          endpointUrl: integration.endpointUrl,
          hasCredentials: Boolean(encryptedCredentials),
        },
      });

      res.status(201).json({ integration });
    } catch (err) {
      next(err);
    }
  }
);

integrationsRouter.post(
  '/integrations/:id/validate',
  requireRoles('ADMIN', 'SRE_ENGINEER'),
  async (req, res, next) => {
    try {
      const integration = await prisma.integration.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
      });
      if (!integration) {
        throw new NotFoundError('Integration not found');
      }

      const headers: Record<string, string> = {};
      if (integration.encryptedCredentials && integration.keyVersion) {
        const raw = decryptSecret(
          integration.encryptedCredentials,
          integration.keyVersion,
          env.encryptionKeys
        );
        const creds = JSON.parse(raw) as { bearerToken?: string; apiKey?: string };
        if (creds.bearerToken) headers.Authorization = `Bearer ${creds.bearerToken}`;
        if (creds.apiKey) headers['X-API-Key'] = creds.apiKey;
      }

      let status: 'CONNECTED' | 'FAILED' = 'FAILED';
      let lastError: string | null = null;
      let httpStatus = 0;

      let probeUrl = integration.endpointUrl.replace(/\/+$/, '');
      if (integration.type === 'PROMETHEUS' && !probeUrl.endsWith('/-/healthy')) {
        probeUrl = `${probeUrl}/-/healthy`;
      } else if ((integration.type === 'LOKI' || integration.type === 'TEMPO') && !probeUrl.endsWith('/ready')) {
        probeUrl = `${probeUrl}/ready`;
      }

      try {
        const probe = await safeProbeEndpoint(probeUrl, {
          allowedLocalHosts: env.ssrfAllowedLocalHosts,
          headers,
          timeoutMs: 5000,
        });
        httpStatus = probe.status;
        if (probe.ok) {
          status = 'CONNECTED';
        } else {
          lastError = `Endpoint returned HTTP ${probe.status}`;
        }
      } catch (probeErr) {
        lastError = probeErr instanceof Error ? probeErr.message : 'Connectivity probe failed';
      }

      const updated = await prisma.integration.update({
        where: { id: integration.id },
        data: {
          status,
          lastCheckedAt: new Date(),
          lastError,
        },
        select: {
          id: true,
          name: true,
          type: true,
          endpointUrl: true,
          status: true,
          lastCheckedAt: true,
          lastError: true,
        },
      });

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'INTEGRATION_VALIDATED',
        resourceType: 'Integration',
        resourceId: integration.id,
        payloadJson: { status, httpStatus, lastError },
      });

      res.json({ integration: updated, httpStatus });
    } catch (err) {
      next(err);
    }
  }
);
