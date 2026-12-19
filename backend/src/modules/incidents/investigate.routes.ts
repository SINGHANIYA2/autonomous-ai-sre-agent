import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { authenticate } from '../../middleware/auth';
import { requireRoles } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { env } from '../../config/env';
import { decryptSecret } from '../../shared/crypto';
import { AppError, NotFoundError, ValidationError } from '../../shared/errors';
import { canTransitionIncident } from './incident-state';
import { appendAuditLog } from '../audit/audit.service';

export const investigateRouter = Router();

investigateRouter.use(authenticate);

interface AiProposedRemediation {
  action_name: string;
  target_service: string;
  parameters: Record<string, unknown>;
  expected_outcome: string;
  prerequisites: string[];
  risk_level: string;
  rollback_notes: string;
}

interface AiInvestigationReport {
  observed_facts: string[];
  hypotheses: unknown[];
  alternative_explanations: string[];
  missing_evidence: string[];
  proposed_remediations: AiProposedRemediation[];
  prompt_injection_detected: boolean;
  llm_usage: Record<string, unknown>;
}

investigateRouter.post(
  '/:id/investigate',
  requireRoles('ADMIN', 'SRE_ENGINEER'),
  async (req, res, next) => {
    try {
      const incident = await prisma.incident.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
        include: {
          application: { include: { integrations: true } },
        },
      });
      if (!incident) {
        throw new NotFoundError('Incident not found');
      }

      if (
        incident.status !== 'INVESTIGATING' &&
        !canTransitionIncident(incident.status, 'INVESTIGATING')
      ) {
        throw new ValidationError(
          `Cannot investigate incident in status "${incident.status}"`
        );
      }

      if (incident.status !== 'INVESTIGATING') {
        await prisma.incident.update({
          where: { id: incident.id },
          data: { status: 'INVESTIGATING' },
        });
      }

      const integrationSources = incident.application.integrations.map((item) => {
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

      const aiResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/investigate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
          'X-Request-Id': req.requestId ?? '',
        },
        body: JSON.stringify({
          tenant_id: req.auth!.tenantId,
          application_id: incident.applicationId,
          app_name: incident.application.name,
          repo_url: incident.application.repoUrl,
          incident_id: incident.id,
          title: incident.title,
          description: incident.description,
          affected_services: incident.affectedServices,
          integrations: integrationSources,
        }),
        signal: AbortSignal.timeout(45000),
      });

      if (!aiResp.ok) {
        throw new AppError(
          `AI Engine investigation failed with HTTP ${aiResp.status}`,
          502,
          'AI_ENGINE_ERROR'
        );
      }

      const report = (await aiResp.json()) as AiInvestigationReport;

      const updatedIncident = await prisma.incident.update({
        where: { id: incident.id },
        data: {
          investigationResult: report as unknown as Prisma.InputJsonValue,
        },
      });

      const createdRemediations = [];
      for (let i = 0; i < report.proposed_remediations.length; i++) {
        const prop = report.proposed_remediations[i];
        const idempKey = `rem:${incident.id}:${prop.action_name}:${prop.target_service}:${i}`;
        const existing = await prisma.remediationRequest.findUnique({
          where: { idempotencyKey: idempKey },
        });
        if (existing) {
          createdRemediations.push(existing);
          continue;
        }
        const rem = await prisma.remediationRequest.create({
          data: {
            tenantId: req.auth!.tenantId,
            incidentId: incident.id,
            actionName: prop.action_name,
            targetService: prop.target_service,
            parameters: prop.parameters as Prisma.InputJsonValue,
            riskLevel: prop.risk_level,
            prerequisites: prop.prerequisites,
            rollbackNotes: prop.rollback_notes,
            status: 'PENDING_POLICY',
            idempotencyKey: idempKey,
          },
        });
        createdRemediations.push(rem);
      }

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'INCIDENT_INVESTIGATED',
        resourceType: 'Incident',
        resourceId: incident.id,
        payloadJson: {
          promptInjectionDetected: report.prompt_injection_detected,
          hypothesesCount: report.hypotheses.length,
          proposedRemediationsCount: createdRemediations.length,
        },
      });

      res.json({
        incident: updatedIncident,
        report,
        remediations: createdRemediations,
      });
    } catch (err) {
      next(err);
    }
  }
);
