import { Router } from 'express';
import { IncidentSeverity, Prisma } from '@prisma/client';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { env } from '../../config/env';
import { decryptSecret } from '../../shared/crypto';
import { NotFoundError, AppError } from '../../shared/errors';
import { appendAuditLog } from '../audit/audit.service';

export const detectRouter = Router();

detectRouter.use(authenticate);

interface AiDetectionFinding {
  service: string;
  detector: string;
  severity: IncidentSeverity;
  title: string;
  description: string;
  idempotency_key: string;
  observed_facts: string[];
  evidence_refs: unknown[];
}

interface AiDetectionResponse {
  checked_services: string[];
  findings: AiDetectionFinding[];
  baseline_status: Record<string, number>;
}

detectRouter.post(
  '/applications/:appId/detect',
  requireRoles('ADMIN', 'SRE_ENGINEER'),
  async (req, res, next) => {
    try {
      const app = await prisma.application.findFirst({
        where: { id: req.params.appId, tenantId: req.auth!.tenantId },
        include: { integrations: true },
      });
      if (!app) {
        throw new NotFoundError('Application not found');
      }

      const integrationSources = app.integrations.map((item) => {
        const headers: Record<string, string> = {};
        if (item.encryptedCredentials && item.keyVersion) {
          const raw = decryptSecret(
            item.encryptedCredentials,
            item.keyVersion,
            env.encryptionKeys
          );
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

      const aiResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/detect`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
          'X-Request-Id': req.requestId ?? '',
        },
        body: JSON.stringify({
          tenant_id: req.auth!.tenantId,
          application_id: app.id,
          integrations: integrationSources,
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!aiResp.ok) {
        throw new AppError(`AI Engine detection failed with HTTP ${aiResp.status}`, 502, 'AI_ENGINE_ERROR');
      }

      const detection = (await aiResp.json()) as AiDetectionResponse;

      // Authoritatively create/deduplicate incidents in PostgreSQL
      const createdIncidents = [];
      for (const finding of detection.findings) {
        const existing = await prisma.incident.findFirst({
          where: {
            tenantId: req.auth!.tenantId,
            idempotencyKey: finding.idempotency_key,
          },
        });
        if (existing) {
          createdIncidents.push({ incident: existing, deduplicated: true });
          continue;
        }

        const incident = await prisma.incident.create({
          data: {
            tenantId: req.auth!.tenantId,
            applicationId: app.id,
            title: finding.title,
            description: finding.description,
            severity: finding.severity,
            status: 'OPEN',
            affectedServices: [finding.service],
            idempotencyKey: finding.idempotency_key,
            evidenceRefs: {
              detector: finding.detector,
              observed_facts: finding.observed_facts,
              refs: finding.evidence_refs,
            } as Prisma.InputJsonValue,
          },
        });

        await appendAuditLog({
          tenantId: req.auth!.tenantId,
          actorId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INCIDENT_DETECTED',
          resourceType: 'Incident',
          resourceId: incident.id,
          payloadJson: {
            detector: finding.detector,
            severity: finding.severity,
            service: finding.service,
          },
        });

        createdIncidents.push({ incident, deduplicated: false });
      }

      res.json({
        checkedServices: detection.checked_services,
        baselineStatus: detection.baseline_status,
        findingsCount: detection.findings.length,
        incidents: createdIncidents,
      });
    } catch (err) {
      next(err);
    }
  }
);
