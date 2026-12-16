import { IncidentStatus } from '@prisma/client';

export const VALID_INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  OPEN: ['INVESTIGATING', 'ESCALATED'],
  INVESTIGATING: ['PENDING_APPROVAL', 'RESOLVED', 'ESCALATED'],
  PENDING_APPROVAL: ['EXECUTING', 'ESCALATED'],
  EXECUTING: ['VERIFYING', 'ESCALATED'],
  VERIFYING: ['RESOLVED', 'ESCALATED'],
  ESCALATED: ['INVESTIGATING', 'RESOLVED'],
  RESOLVED: [],
};

export function canTransitionIncident(
  from: IncidentStatus,
  to: IncidentStatus
): boolean {
  return VALID_INCIDENT_TRANSITIONS[from].includes(to);
}
