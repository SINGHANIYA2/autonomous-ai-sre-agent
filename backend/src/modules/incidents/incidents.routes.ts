import { Router } from 'express';
import { IncidentSeverity, IncidentStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireRoles, ALL_ROLES } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { canTransitionIncident } from './incident-state';
import { appendAuditLog } from '../audit/audit.service';

export const incidentsRouter = Router();

incidentsRouter.use(authenticate);

const createIncidentSchema = z.object({
  applicationId: z.string().uuid(),
  title: z.string().min(3).max(200),
  description: z.string().min(3).max(4000),
  severity: z.nativeEnum(IncidentSeverity),
  affectedServices: z.array(z.string().min(1)).default([]),
  idempotencyKey: z.string().min(4).max(128),
  evidenceRefs: z.record(z.unknown()).optional(),
});

const transitionSchema = z.object({
  targetStatus: z.nativeEnum(IncidentStatus),
  reason: z.string().max(500).optional(),
});

incidentsRouter.get('/', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const incidents = await prisma.incident.findMany({
      where: { tenantId: req.auth!.tenantId },
      orderBy: { detectedAt: 'desc' },
      take: 100,
    });
    res.json({ incidents });
  } catch (err) {
    next(err);
  }
});

incidentsRouter.post('/', requireRoles('ADMIN', 'SRE_ENGINEER'), async (req, res, next) => {
  try {
    const body = createIncidentSchema.parse(req.body);

    const app = await prisma.application.findFirst({
      where: { id: body.applicationId, tenantId: req.auth!.tenantId },
    });
    if (!app) {
      throw new NotFoundError('Application not found');
    }

    // Idempotent check scoped to tenant
    const existing = await prisma.incident.findFirst({
      where: {
        tenantId: req.auth!.tenantId,
        idempotencyKey: body.idempotencyKey,
      },
    });
    if (existing) {
      res.status(200).json({ incident: existing, deduplicated: true });
      return;
    }

    const incident = await prisma.incident.create({
      data: {
        tenantId: req.auth!.tenantId,
        applicationId: app.id,
        title: body.title,
        description: body.description,
        severity: body.severity,
        status: 'OPEN',
        affectedServices: body.affectedServices,
        idempotencyKey: body.idempotencyKey,
        evidenceRefs: (body.evidenceRefs ?? {}) as Prisma.InputJsonValue,
      },
    });

    await appendAuditLog({
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
      actorRole: req.auth!.role,
      action: 'INCIDENT_CREATED',
      resourceType: 'Incident',
      resourceId: incident.id,
      payloadJson: { severity: incident.severity, title: incident.title },
    });

    res.status(201).json({ incident, deduplicated: false });
  } catch (err) {
    next(err);
  }
});

incidentsRouter.get('/:id', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const incident = await prisma.incident.findFirst({
      where: { id: req.params.id, tenantId: req.auth!.tenantId },
      include: { remediations: true },
    });
    if (!incident) {
      throw new NotFoundError('Incident not found');
    }
    res.json({ incident });
  } catch (err) {
    next(err);
  }
});

incidentsRouter.patch(
  '/:id/transition',
  requireRoles('ADMIN', 'SRE_ENGINEER', 'APPROVER'),
  async (req, res, next) => {
    try {
      const body = transitionSchema.parse(req.body);
      const incident = await prisma.incident.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
      });
      if (!incident) {
        throw new NotFoundError('Incident not found');
      }

      if (!canTransitionIncident(incident.status, body.targetStatus)) {
        throw new ValidationError(
          `Invalid incident state transition from "${incident.status}" to "${body.targetStatus}"`
        );
      }

      const updated = await prisma.incident.update({
        where: { id: incident.id },
        data: {
          status: body.targetStatus,
          resolvedAt: body.targetStatus === 'RESOLVED' ? new Date() : incident.resolvedAt,
        },
      });

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'INCIDENT_STATUS_TRANSITION',
        resourceType: 'Incident',
        resourceId: incident.id,
        payloadJson: {
          from: incident.status,
          to: body.targetStatus,
          reason: body.reason ?? null,
        },
      });

      res.json({ incident: updated });
    } catch (err) {
      next(err);
    }
  }
);
