import crypto from 'crypto';
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { requireRoles, ALL_ROLES } from '../../middleware/rbac';
import { prisma } from '../../shared/prisma';
import { env } from '../../config/env';
import { decryptSecret } from '../../shared/crypto';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors';
import { evaluateRemediationPolicy } from './policy';
import { appendAuditLog } from '../audit/audit.service';

export const remediationRouter = Router();

remediationRouter.use(authenticate);

const decisionSchema = z.object({
  reason: z.string().max(500).optional(),
});

const executeSchema = z.object({
  dryRun: z.boolean().default(false),
});

remediationRouter.get('/', requireRoles(...ALL_ROLES), async (req, res, next) => {
  try {
    const remediations = await prisma.remediationRequest.findMany({
      where: { tenantId: req.auth!.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ remediations });
  } catch (err) {
    next(err);
  }
});

remediationRouter.post(
  '/:id/evaluate-policy',
  requireRoles('ADMIN', 'SRE_ENGINEER'),
  async (req, res, next) => {
    try {
      const rem = await prisma.remediationRequest.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
      });
      if (!rem) throw new NotFoundError('Remediation request not found');

      if (rem.status !== 'PENDING_POLICY') {
        throw new ValidationError(`Remediation is already in status "${rem.status}"`);
      }

      const policy = evaluateRemediationPolicy({
        actionName: rem.actionName,
        targetService: rem.targetService,
        riskLevel: rem.riskLevel,
      });

      const nextStatus = !policy.allowed
        ? 'REJECTED'
        : policy.requiresApproval
          ? 'PENDING_APPROVAL'
          : 'APPROVED';

      const updated = await prisma.remediationRequest.update({
        where: { id: rem.id },
        data: {
          status: nextStatus,
          decisionReason: policy.reason,
        },
      });

      if (nextStatus === 'PENDING_APPROVAL') {
        await prisma.incident.update({
          where: { id: rem.incidentId },
          data: { status: 'PENDING_APPROVAL' },
        });
      }

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'REMEDIATION_POLICY_EVALUATED',
        resourceType: 'RemediationRequest',
        resourceId: rem.id,
        payloadJson: { allowed: policy.allowed, nextStatus, reason: policy.reason },
      });

      res.json({ remediation: updated, policy });
    } catch (err) {
      next(err);
    }
  }
);

remediationRouter.post(
  '/:id/approve',
  requireRoles('APPROVER', 'ADMIN'),
  async (req, res, next) => {
    try {
      const body = decisionSchema.parse(req.body ?? {});
      const rem = await prisma.remediationRequest.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
      });
      if (!rem) throw new NotFoundError('Remediation request not found');

      if (rem.status !== 'PENDING_APPROVAL') {
        throw new ValidationError(`Cannot approve remediation in status "${rem.status}"`);
      }

      const approvalWindowMs = 30 * 60 * 1000;
      const updated = await prisma.remediationRequest.update({
        where: { id: rem.id },
        data: {
          status: 'APPROVED',
          approvedById: req.auth!.userId,
          approvalExpiresAt: new Date(Date.now() + approvalWindowMs),
          decisionReason: body.reason ?? 'Approved by authorized Approver',
        },
      });

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'REMEDIATION_APPROVED',
        resourceType: 'RemediationRequest',
        resourceId: rem.id,
        payloadJson: { reason: updated.decisionReason },
      });

      res.json({ remediation: updated });
    } catch (err) {
      next(err);
    }
  }
);

remediationRouter.post(
  '/:id/reject',
  requireRoles('APPROVER', 'ADMIN'),
  async (req, res, next) => {
    try {
      const body = decisionSchema.parse(req.body ?? {});
      const rem = await prisma.remediationRequest.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
      });
      if (!rem) throw new NotFoundError('Remediation request not found');

      if (rem.status !== 'PENDING_APPROVAL') {
        throw new ValidationError(`Cannot reject remediation in status "${rem.status}"`);
      }

      const updated = await prisma.remediationRequest.update({
        where: { id: rem.id },
        data: {
          status: 'REJECTED',
          rejectedById: req.auth!.userId,
          decisionReason: body.reason ?? 'Rejected by Approver',
        },
      });

      await prisma.incident.update({
        where: { id: rem.incidentId },
        data: { status: 'ESCALATED' },
      });

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'REMEDIATION_REJECTED',
        resourceType: 'RemediationRequest',
        resourceId: rem.id,
        payloadJson: { reason: updated.decisionReason },
      });

      res.json({ remediation: updated });
    } catch (err) {
      next(err);
    }
  }
);

remediationRouter.post(
  '/:id/execute',
  requireRoles('ADMIN', 'SRE_ENGINEER'),
  async (req, res, next) => {
    try {
      const { dryRun } = executeSchema.parse(req.body ?? {});
      const rem = await prisma.remediationRequest.findFirst({
        where: { id: req.params.id, tenantId: req.auth!.tenantId },
        include: { incident: { include: { application: { include: { integrations: true } } } } },
      });
      if (!rem) throw new NotFoundError('Remediation request not found');

      if (rem.status !== 'APPROVED') {
        throw new ValidationError(`Remediation must be APPROVED before execution (current: "${rem.status}")`);
      }

      if (rem.approvalExpiresAt && rem.approvalExpiresAt < new Date()) {
        await prisma.remediationRequest.update({
          where: { id: rem.id },
          data: { status: 'REJECTED', decisionReason: 'Approval expired before execution' },
        });
        throw new ValidationError('Approval has expired (30-minute window). Please re-evaluate and re-approve.');
      }

      // Atomic transition prevents duplicate concurrent execution
      const lockResult = await prisma.remediationRequest.updateMany({
        where: { id: rem.id, tenantId: req.auth!.tenantId, status: 'APPROVED' },
        data: { status: 'EXECUTING' },
      });
      if (lockResult.count === 0) {
        throw new ConflictError('Remediation is already executing or no longer in APPROVED state');
      }
      await prisma.incident.update({
        where: { id: rem.incidentId },
        data: { status: 'EXECUTING' },
      });

      // Normalize localhost target to sample-product if health check was registered on localhost
      const scopedTarget = rem.targetService === 'localhost' ? 'sample-product' : rem.targetService;

      const payloadString = JSON.stringify({
        remediation_id: rem.id,
        tenant_id: rem.tenantId,
        incident_id: rem.incidentId,
        action_name: rem.actionName,
        target_service: scopedTarget,
        parameters: rem.parameters,
        dry_run: dryRun,
      });

      const signature = crypto
        .createHmac('sha256', env.EXECUTOR_SIGNING_SECRET)
        .update(payloadString, 'utf8')
        .digest('hex');

      const execResp = await fetch(`${env.REMEDIATION_EXECUTOR_URL}/api/v1/execute`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Executor-Token': env.REMEDIATION_EXECUTOR_TOKEN,
          'X-Executor-Signature': signature,
          'X-Request-Id': req.requestId ?? '',
        },
        body: payloadString,
        signal: AbortSignal.timeout(10000),
      });

      if (!execResp.ok) {
        await prisma.remediationRequest.update({
          where: { id: rem.id },
          data: { status: 'FAILED' },
        });
        await prisma.incident.update({
          where: { id: rem.incidentId },
          data: { status: 'ESCALATED' },
        });
        throw new AppError(`Isolated remediation executor returned HTTP ${execResp.status}`, 502, 'EXECUTOR_ERROR');
      }

      const execResult = (await execResp.json()) as Record<string, unknown>;

      if (dryRun) {
        const updatedRem = await prisma.remediationRequest.update({
          where: { id: rem.id },
          data: {
            status: 'APPROVED',
            executionResult: execResult as Prisma.InputJsonValue,
          },
        });
        await prisma.incident.update({
          where: { id: rem.incidentId },
          data: { status: 'PENDING_APPROVAL' },
        });
        res.json({ remediation: updatedRem, execution: execResult, verification: null });
        return;
      }

      // Transition to VERIFYING and run independent recovery verification
      await prisma.incident.update({
        where: { id: rem.incidentId },
        data: { status: 'VERIFYING' },
      });

      const integrationSources = rem.incident.application.integrations.map((item) => {
        const headers: Record<string, string> = {};
        if (item.encryptedCredentials && item.keyVersion) {
          const raw = decryptSecret(item.encryptedCredentials, item.keyVersion, env.encryptionKeys);
          const creds = JSON.parse(raw) as { bearerToken?: string; apiKey?: string };
          if (creds.bearerToken) headers.Authorization = `Bearer ${creds.bearerToken}`;
          if (creds.apiKey) headers['X-API-Key'] = creds.apiKey;
        }
        return { type: item.type, endpoint_url: item.endpointUrl, headers };
      });

      const verifyResp = await fetch(`${env.AI_ENGINE_URL}/api/v1/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': env.AI_ENGINE_INTERNAL_TOKEN,
          'X-Request-Id': req.requestId ?? '',
        },
        body: JSON.stringify({
          tenant_id: rem.tenantId,
          application_id: rem.incident.applicationId,
          incident_id: rem.incidentId,
          target_service: scopedTarget,
          integrations: integrationSources,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const verification = verifyResp.ok
        ? ((await verifyResp.json()) as { verified: boolean; summary: string; checks: unknown[] })
        : { verified: false, summary: 'Verification service unavailable', checks: [] };

      const finalIncidentStatus = verification.verified ? 'RESOLVED' : 'ESCALATED';
      const finalRemStatus = verification.verified ? 'SUCCEEDED' : 'FAILED';

      const updatedRem = await prisma.remediationRequest.update({
        where: { id: rem.id },
        data: {
          status: finalRemStatus,
          executionResult: execResult as Prisma.InputJsonValue,
        },
      });

      const updatedIncident = await prisma.incident.update({
        where: { id: rem.incidentId },
        data: {
          status: finalIncidentStatus,
          verificationResult: verification as unknown as Prisma.InputJsonValue,
          resolvedAt: verification.verified ? new Date() : null,
        },
      });

      await appendAuditLog({
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: verification.verified ? 'REMEDIATION_VERIFIED_RESOLVED' : 'REMEDIATION_FAILED_ESCALATED',
        resourceType: 'Incident',
        resourceId: rem.incidentId,
        payloadJson: {
          remediationId: rem.id,
          verified: verification.verified,
          summary: verification.summary,
        },
      });

      res.json({
        remediation: updatedRem,
        incident: updatedIncident,
        execution: execResult,
        verification,
      });
    } catch (err) {
      next(err);
    }
  }
);
