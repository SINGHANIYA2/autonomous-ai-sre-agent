export const ALLOWED_REMEDIATION_ACTIONS = new Set([
  'restart_service_pool_or_reset',
  'rollback_deployment',
  'reset_fault_state',
  'sandbox_dry_run',
]);

export const ALLOWED_TARGET_SERVICES = new Set([
  'sample-login',
  'sample-product',
  'sample-payment',
  'sample-order',
  'localhost',
]);

export interface PolicyEvaluationResult {
  allowed: boolean;
  requiresApproval: boolean;
  reason: string;
}

export function evaluateRemediationPolicy(input: {
  actionName: string;
  targetService: string;
  riskLevel: string;
}): PolicyEvaluationResult {
  if (!ALLOWED_REMEDIATION_ACTIONS.has(input.actionName)) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Action "${input.actionName}" is not in the deterministic allowlist.`,
    };
  }

  if (!ALLOWED_TARGET_SERVICES.has(input.targetService)) {
    return {
      allowed: false,
      requiresApproval: false,
      reason: `Target service "${input.targetService}" is not in allowed scoped targets.`,
    };
  }

  // All non-dry-run remediation actions require explicit Approver sign-off
  const requiresApproval = input.actionName !== 'sandbox_dry_run';
  return {
    allowed: true,
    requiresApproval,
    reason: requiresApproval
      ? 'Action is allowlisted and requires explicit Approver sign-off before execution.'
      : 'Sandbox dry-run is allowlisted without restricted execution privileges.',
  };
}
