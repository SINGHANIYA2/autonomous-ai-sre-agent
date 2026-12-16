import { describe, it, expect } from 'vitest';
import {
  GENESIS_HASH,
  computeAuditEntryHash,
  verifyAuditEntriesChain,
} from '../src/modules/audit/audit.service';

function makeEntry(sequence: number, prevHash: string, action: string) {
  const createdAt = new Date(`2026-12-15T10:00:0${sequence}.000Z`);
  const entryHash = computeAuditEntryHash({
    tenantId: 'tenant-1',
    sequence,
    actorId: 'user-1',
    actorRole: 'ADMIN',
    action,
    resourceType: 'Incident',
    resourceId: `inc-${sequence}`,
    payloadJson: { step: sequence },
    prevHash,
    createdAtIso: createdAt.toISOString(),
  });

  return {
    tenantId: 'tenant-1',
    sequence,
    actorId: 'user-1',
    actorRole: 'ADMIN',
    action,
    resourceType: 'Incident',
    resourceId: `inc-${sequence}`,
    payloadJson: { step: sequence },
    prevHash,
    entryHash,
    createdAt,
  };
}

describe('Tamper-Evident Audit Hash Chain', () => {
  it('validates an intact hash chain even if JSONB reorders payload keys', () => {
    const e1 = makeEntry(1, GENESIS_HASH, 'INCIDENT_CREATED');
    const createdAt2 = new Date('2026-12-15T10:00:02.000Z');
    const hash2 = computeAuditEntryHash({
      tenantId: 'tenant-1',
      sequence: 2,
      actorId: 'user-1',
      actorRole: 'ADMIN',
      action: 'TENANT_REGISTERED',
      resourceType: 'Tenant',
      resourceId: 't-1',
      payloadJson: { tenantSlug: 'demo', adminEmail: 'a@b.com' },
      prevHash: e1.entryHash,
      createdAtIso: createdAt2.toISOString(),
    });
    const e2 = {
      tenantId: 'tenant-1',
      sequence: 2,
      actorId: 'user-1',
      actorRole: 'ADMIN',
      action: 'TENANT_REGISTERED',
      resourceType: 'Tenant',
      resourceId: 't-1',
      payloadJson: { adminEmail: 'a@b.com', tenantSlug: 'demo' }, // Reordered by JSONB
      prevHash: e1.entryHash,
      entryHash: hash2,
      createdAt: createdAt2,
    };

    const result = verifyAuditEntriesChain([e1, e2]);
    expect(result.valid).toBe(true);
    expect(result.checkedCount).toBe(2);
  });

  it('detects payload tampering', () => {
    const e1 = makeEntry(1, GENESIS_HASH, 'INCIDENT_CREATED');
    const e2 = makeEntry(2, e1.entryHash, 'INCIDENT_STATUS_TRANSITION');

    e1.payloadJson = { step: 999 }; // Tamper!
    const result = verifyAuditEntriesChain([e1, e2]);
    expect(result.valid).toBe(false);
    expect(result.brokenAtSequence).toBe(1);
  });

  it('detects deleted entry (sequence gap)', () => {
    const e1 = makeEntry(1, GENESIS_HASH, 'INCIDENT_CREATED');
    const e2 = makeEntry(2, e1.entryHash, 'INCIDENT_STATUS_TRANSITION');
    const e3 = makeEntry(3, e2.entryHash, 'INCIDENT_RESOLVED');

    const result = verifyAuditEntriesChain([e1, e3]);
    expect(result.valid).toBe(false);
    expect(result.brokenAtSequence).toBe(3);
  });
});
