import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireRoles, ALL_ROLES } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { env } from '../../config/env';
import { decryptSecret } from '../../shared/crypto';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors';
import { appendAuditLog } from '../audit/audit.service';

export const applicationsRouter = Router();

applicationsRouter.use(authenticate);

const createAppSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
  environment: z.string().min(2).max(40).default('production'),
  ownerTeam: z.string().min(2).max(100),
  repoUrl: z
    .string()
    .url()
    .regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/)?$/, 'Must be a valid https://github.com/owner/repo URL')
    .optional()
    .or(z.literal('')),
});

const updateRepoSchema = z.object({
  repoUrl: z
    .string()
    .url()
    .regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\/)?$/, 'Must be a valid https://github.com/owner/repo URL')
    .or(z.literal('')),
});

applicationsRouter.get('/', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const applications = await prisma.application.findMany({
      where: { tenantId: req.auth!.tenantId },
      include: {
        integrations: {
          select: {
            id: true,
            name: true,
            type: true,
            endpointUrl: true,
            status: true,
            isReadOnly: true,
            lastCheckedAt: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ applications });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post('/', requireRoles('ADMIN', 'SRE_ENGINEER'), async (req, res, next) => {
  try {
    const body = createAppSchema.parse(req.body);
    const existing = await prisma.application.findUnique({
      where: { tenantId_name: { tenantId: req.auth!.tenantId, name: body.name } },
    });
    if (existing) {
      throw new ConflictError(`Application "${body.name}" already exists`);
    }

    const application = await prisma.application.create({
      data: {
        tenantId: req.auth!.tenantId,
        name: body.name,
        description: body.description,
        environment: body.environment,
        ownerTeam: body.ownerTeam,
        repoUrl: body.repoUrl ? body.repoUrl.replace(/\/+$/, '') : null,
      },
    });

    await appendAuditLog({
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'APPLICATION_CREATED',
      resourceType: 'Application',
      resourceId: application.id,
      payloadJson: { name: application.name, environment: application.environment },
    });

    res.status(201).json({ application });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get('/:id', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
      include: {
        integrations: {
          select: {
            id: true,
            name: true,
            type: true,
            endpointUrl: true,
            status: true,
            isReadOnly: true,
            keyVersion: true,
            lastCheckedAt: true,
            lastError: true,
          },
        },
      },
    });
    if (!application) {
      throw new NotFoundError('Application not found');
    }
    res.json({ application });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.patch('/:id/repo', requireRoles('ADMIN', 'SRE_ENGINEER'), async (req, res, next) => {
  try {
    const body = updateRepoSchema.parse(req.body);
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
    });
    if (!application) throw new NotFoundError('Application not found');

    const normalized = body.repoUrl ? body.repoUrl.replace(/\/+$/, '') : null;
    const updated = await prisma.application.update({
      where: { id: application.id },
      data: { repoUrl: normalized },
    });

    await appendAuditLog({
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'APPLICATION_REPO_UPDATED',
      resourceType: 'Application',
      resourceId: application.id,
      payloadJson: { repoUrl: normalized },
    });

    res.json({ application: updated });
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get('/:id/graph', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
    });
    if (!application) throw new NotFoundError('Application not found');

    const aiResp = await fetch(
      `${env.AI_ENGINE_URL}/api/v1/graphrag/topology?tenant_id=${encodeURIComponent(req.auth!.tenantId)}&application_id=${encodeURIComponent(application.id)}`,
      {
        headers: { 'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN },
      }
    );
    if (!aiResp.ok) {
      throw new AppError(`AI Engine graph topology failed with HTTP ${aiResp.status}`, 502, 'AI_ENGINE_ERROR');
    }
    const graph = await aiResp.json();
    res.json(graph);
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post('/:id/graph/seed', requireRoles('ADMIN', 'SRE_ENGINEER'), async (req, res, next) => {
  try {
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
      include: {
        integrations: true,
        incidents: {
          include: { remediations: true },
          orderBy: { detectedAt: 'desc' },
          take: 50,
        },
      },
    });
    if (!application) throw new NotFoundError('Application not found');

    if (application.name === 'sample-ecommerce') {
      const demoResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/graphrag/seed`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
        },
        body: JSON.stringify({
          tenant_id: req.auth!.tenantId,
          application_id: application.id,
        }),
      });
      if (!demoResp.ok) {
        throw new AppError(`AI Engine graph seed failed with HTTP ${demoResp.status}`, 502, 'AI_ENGINE_ERROR');
      }
      res.json(await demoResp.json());
      return;
    }

    const mappedIncidents = application.incidents.map((inc) => {
      const inv = inc.investigationResult as {
        hypotheses?: Array<{ hypothesis?: string; confidence?: number }>;
      } | null;
      const topHyp = inv?.hypotheses?.[0];
      const topRem = inc.remediations?.[0];
      return {
        id: inc.id,
        title: inc.title,
        severity: inc.severity,
        status: inc.status,
        detected_at: inc.detectedAt.toISOString(),
        affected_services: inc.affectedServices,
        root_cause: topHyp?.hypothesis ?? null,
        confidence: topHyp?.confidence ?? 0.7,
        resolution_action: topRem?.actionName ?? null,
        resolution_summary: topRem?.rollbackNotes ?? null,
      };
    });

    const syncResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/graphrag/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
        'X-Request-Id': req.requestId ?? '',
      },
      body: JSON.stringify({
        tenant_id: req.auth!.tenantId,
        application_id: application.id,
        app_name: application.name,
        repo_url: application.repoUrl,
        integrations: application.integrations.map((i) => ({
          name: i.name,
          type: i.type,
          endpoint_url: i.endpointUrl,
        })),
        incidents: mappedIncidents,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!syncResp.ok) {
      throw new AppError(`AI Engine graph sync failed with HTTP ${syncResp.status}`, 502, 'AI_ENGINE_ERROR');
    }
    res.json(await syncResp.json());
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post('/:id/graph/query', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
    });
    if (!application) throw new NotFoundError('Application not found');

    const body = z
      .object({
        query: z.string().min(2),
        mode: z.enum(['vector_only', 'graph_only', 'hybrid']).default('hybrid'),
        service_names: z.array(z.string()).default([]),
      })
      .parse(req.body);

    const aiResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/graphrag/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
      },
      body: JSON.stringify({
        tenant_id: req.auth!.tenantId,
        application_id: application.id,
        query: body.query,
        service_names: body.service_names,
        mode: body.mode,
        top_k: 5,
      }),
    });
    if (!aiResp.ok) {
      throw new AppError(`AI Engine graph query failed with HTTP ${aiResp.status}`, 502, 'AI_ENGINE_ERROR');
    }
    res.json(await aiResp.json());
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post('/:id/graph/edge', requireRoles('ADMIN', 'SRE_ENGINEER'), async (req, res, next) => {
  try {
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
    });
    if (!application) throw new NotFoundError('Application not found');

    const body = z
      .object({
        sourceName: z.string().min(1).max(100),
        sourceType: z.enum(['Service', 'Database', 'Container', 'Deployment']).default('Service'),
        relationship: z.enum(['CONNECTS_TO', 'DEPENDS_ON', 'DEPLOYED_TO']).default('CONNECTS_TO'),
        targetName: z.string().min(1).max(100),
        targetType: z.enum(['Service', 'Database', 'Container', 'Deployment']).default('Service'),
      })
      .parse(req.body);

    const aiResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/graphrag/edge`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
      },
      body: JSON.stringify({
        tenant_id: req.auth!.tenantId,
        application_id: application.id,
        app_name: application.name,
        source_name: body.sourceName,
        source_type: body.sourceType,
        relationship: body.relationship,
        target_name: body.targetName,
        target_type: body.targetType,
      }),
    });
    if (!aiResp.ok) {
      throw new AppError(`AI Engine graph edge failed with HTTP ${aiResp.status}`, 502, 'AI_ENGINE_ERROR');
    }
    res.status(201).json(await aiResp.json());
  } catch (err) {
    next(err);
  }
});

applicationsRouter.get('/:id/telemetry', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const application = await prisma.application.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
      include: { integrations: true },
    });
    if (!application) throw new NotFoundError('Application not found');

    const logQuery =
      typeof req.query.logQuery === 'string' && req.query.logQuery.trim()
        ? req.query.logQuery.trim()
        : '{job=~".+"}';
    const rawLookback = Number(req.query.lookbackSeconds);
    const lookbackSeconds =
      Number.isFinite(rawLookback) && rawLookback >= 300 && rawLookback <= 7200
        ? Math.round(rawLookback)
        : 900;

    const integrationSources = application.integrations.map((item) => {
      const headers: Record<string, string> = {};
      if (item.encryptedCredentials && item.keyVersion) {
        const raw = decryptSecret(item.encryptedCredentials, item.keyVersion, env.encryptionKeys);
        const creds = JSON.parse(raw) as { bearerToken?: string; apiKey?: string };
        if (creds.bearerToken) headers.Authorization = `Bearer ${creds.bearerToken}`;
        if (creds.apiKey) headers['X-API-Key'] = creds.apiKey;
      }
      return {
        name: item.name,
        type: item.type,
        endpoint_url: item.endpointUrl,
        headers,
      };
    });

    const aiResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/telemetry/snapshot`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
        'X-Request-Id': req.requestId ?? '',
      },
      body: JSON.stringify({
        integrations: integrationSources,
        log_query: logQuery,
        lookback_seconds: lookbackSeconds,
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!aiResp.ok) {
      throw new AppError(`AI Engine telemetry snapshot failed with HTTP ${aiResp.status}`, 502, 'AI_ENGINE_ERROR');
    }

    res.json(await aiResp.json());
  } catch (err) {
    next(err);
  }
});
