import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/prisma';
import { sha256Hex } from '../../shared/crypto';

export const GENESIS_HASH = '0'.repeat(64);

export interface AuditHashInput {
  tenantId: string;
  sequence: number;
  actorId: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  payloadJson: unknown;
  prevHash: string;
  createdAtIso: string;
}

export function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJson);
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalizeJson((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeAuditEntryHash(input: AuditHashInput): string {
  const canonical = JSON.stringify({
    tenantId: input.tenantId,
    sequence: input.sequence,
    actorId: input.actorId,
    actorRole: input.actorRole,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    payloadJson: canonicalizeJson(input.payloadJson),
    prevHash: input.prevHash,
    createdAtIso: input.createdAtIso,
  });
  return sha256Hex(canonical);
}

export interface AppendAuditParams {
  tenantId: string;
  actorId: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  payloadJson?: Record<string, unknown>;
}

export async function appendAuditLog(params: AppendAuditParams) {
  const createdAt = new Date();
  const createdAtIso = createdAt.toISOString();
  const payload = (params.payloadJson ?? {}) as Prisma.InputJsonValue;

  return prisma.$transaction(async (tx) => {
    const lastEntry = await tx.auditLog.findFirst({
      where: { tenantId: params.tenantId },
      orderBy: { sequence: 'desc' },
    });

    const sequence = lastEntry ? lastEntry.sequence + 1 : 1;
    const prevHash = lastEntry ? lastEntry.entryHash : GENESIS_HASH;

    const entryHash = computeAuditEntryHash({
      tenantId: params.tenantId,
      sequence,
      actorId: params.actorId,
      actorRole: params.actorRole,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId ?? null,
      payloadJson: payload,
      prevHash,
      createdAtIso,
    });

    return tx.auditLog.create({
      data: {
        tenantId: params.tenantId,
        sequence,
        actorId: params.actorId,
        actorRole: params.actorRole,
        action: params.action,
        resourceType: params.resourceType,
        resourceId: params.resourceId ?? null,
        payloadJson: payload,
        prevHash,
        entryHash,
        createdAt,
      },
    });
  });
}

export interface AuditChainVerificationResult {
  valid: boolean;
  checkedCount: number;
  brokenAtSequence?: number;
  reason?: string;
}

export function verifyAuditEntriesChain(
  entries: Array<{
    tenantId: string;
    sequence: number;
    actorId: string | null;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string | null;
    payloadJson: unknown;
    prevHash: string;
    entryHash: string;
    createdAt: Date;
  }>
): AuditChainVerificationResult {
  let expectedPrevHash = GENESIS_HASH;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const expectedSequence = i + 1;

    if (entry.sequence !== expectedSequence) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSequence: entry.sequence,
        reason: `Sequence gap detected: expected ${expectedSequence}, got ${entry.sequence}`,
      };
    }

    if (entry.prevHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSequence: entry.sequence,
        reason: 'prevHash mismatch',
      };
    }

    const recomputed = computeAuditEntryHash({
      tenantId: entry.tenantId,
      sequence: entry.sequence,
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      payloadJson: entry.payloadJson,
      prevHash: entry.prevHash,
      createdAtIso: entry.createdAt.toISOString(),
    });

    if (recomputed !== entry.entryHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenAtSequence: entry.sequence,
        reason: 'entryHash mismatch (record tampered)',
      };
    }

    expectedPrevHash = entry.entryHash;
  }

  return { valid: true, checkedCount: entries.length };
}

export async function verifyTenantAuditChain(
  tenantId: string
): Promise<AuditChainVerificationResult> {
  const entries = await prisma.auditLog.findMany({
    where: { tenantId },
    orderBy: { sequence: 'asc' },
  });
  return verifyAuditEntriesChain(entries);
}
