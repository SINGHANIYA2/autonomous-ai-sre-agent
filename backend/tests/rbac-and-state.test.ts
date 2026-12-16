import { describe, it, expect, vi } from 'vitest';
import { Request, Response } from 'express';
import { requireRoles } from '../src/middleware/rbac';
import { canTransitionIncident } from '../src/modules/incidents/incident-state';

describe('4-Role RBAC Middleware', () => {
  it('permits allowed roles and blocks unauthorized roles', () => {
    const middleware = requireRoles('ADMIN', 'APPROVER');
    const res = {} as Response;

    const nextAllowed = vi.fn();
    middleware(
      { auth: { userId: 'u1', tenantId: 't1', role: 'APPROVER', email: 'a@x.com' } } as unknown as Request,
      res,
      nextAllowed
    );
    expect(nextAllowed).toHaveBeenCalledWith();

    const nextDenied = vi.fn();
    middleware(
      { auth: { userId: 'u2', tenantId: 't1', role: 'VIEWER', email: 'v@x.com' } } as unknown as Request,
      res,
      nextDenied
    );
    const err = nextDenied.mock.calls[0][0];
    expect(err).toBeInstanceOf(Error);
    expect(err.statusCode).toBe(403);
  });
});

describe('Authoritative Incident State Machine', () => {
  it('allows valid lifecycle transitions', () => {
    expect(canTransitionIncident('OPEN', 'INVESTIGATING')).toBe(true);
    expect(canTransitionIncident('INVESTIGATING', 'PENDING_APPROVAL')).toBe(true);
    expect(canTransitionIncident('PENDING_APPROVAL', 'EXECUTING')).toBe(true);
    expect(canTransitionIncident('EXECUTING', 'VERIFYING')).toBe(true);
    expect(canTransitionIncident('VERIFYING', 'RESOLVED')).toBe(true);
  });

  it('rejects invalid shortcuts or transitions out of RESOLVED', () => {
    expect(canTransitionIncident('OPEN', 'RESOLVED')).toBe(false);
    expect(canTransitionIncident('RESOLVED', 'OPEN')).toBe(false);
    expect(canTransitionIncident('PENDING_APPROVAL', 'RESOLVED')).toBe(false);
  });
});
