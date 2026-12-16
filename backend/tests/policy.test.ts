import { describe, it, expect } from 'vitest';
import { evaluateRemediationPolicy } from '../src/modules/remediation/policy';

describe('Deterministic Remediation Policy Gate', () => {
  it('blocks actions outside the allowlist', () => {
    const res = evaluateRemediationPolicy({
      actionName: 'exec_arbitrary_shell',
      targetService: 'sample-product',
      riskLevel: 'HIGH',
    });
    expect(res.allowed).toBe(false);
  });

  it('blocks targets outside scoped services', () => {
    const res = evaluateRemediationPolicy({
      actionName: 'rollback_deployment',
      targetService: 'prod-core-db',
      riskLevel: 'HIGH',
    });
    expect(res.allowed).toBe(false);
  });

  it('requires explicit approval for allowlisted restricted actions', () => {
    const res = evaluateRemediationPolicy({
      actionName: 'restart_service_pool_or_reset',
      targetService: 'sample-product',
      riskLevel: 'LOW',
    });
    expect(res.allowed).toBe(true);
    expect(res.requiresApproval).toBe(true);
  });
});
