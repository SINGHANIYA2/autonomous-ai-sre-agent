import {
  Application,
  AuditLog,
  GraphRagMergedItem,
  GraphTopology,
  Incident,
  RemediationRequest,
  TelemetrySnapshot,
  User,
} from '../types/api';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1';

export function getStoredToken(): string | null {
  return localStorage.getItem('sre_access_token');
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem('sre_access_token', token);
  else localStorage.removeItem('sre_access_token');
}

export function getStoredRefreshToken(): string | null {
  return localStorage.getItem('sre_refresh_token');
}

export function setStoredRefreshToken(token: string | null): void {
  if (token) localStorage.setItem('sre_refresh_token', token);
  else localStorage.removeItem('sre_refresh_token');
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `HTTP ${res.status}`);
  }
  return data as T;
}

export interface OtpChallenge {
  requiresOtp: boolean;
  purpose: 'REGISTER' | 'LOGIN';
  tenantSlug: string;
  email: string;
  deliveryMode: 'smtp' | 'console_dev';
  message: string;
}

export const sreApi = {
  login: (body: { tenantSlug: string; email: string; password: string }) =>
    apiFetch<{ user: User; accessToken: string; refreshToken?: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  register: (body: {
    tenantName: string;
    tenantSlug: string;
    fullName: string;
    email: string;
    password: string;
  }) =>
    apiFetch<OtpChallenge>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  verifyOtp: (body: {
    tenantSlug: string;
    email: string;
    code: string;
    purpose: 'REGISTER' | 'LOGIN';
  }) =>
    apiFetch<{ user: User; accessToken: string; refreshToken?: string }>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  logout: (refreshToken?: string | null) =>
    apiFetch<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: refreshToken ?? undefined }),
    }),

  resendOtp: (body: { tenantSlug: string; email: string; purpose: 'REGISTER' | 'LOGIN' }) =>
    apiFetch<{ resent: boolean; message: string }>('/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  forgotPassword: (body: { tenantSlug: string; email: string }) =>
    apiFetch<{ sent: boolean; message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  resetPassword: (body: { tenantSlug: string; email: string; code: string; newPassword: string }) =>
    apiFetch<{ reset: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  forgotTenant: (body: { email: string }) =>
    apiFetch<{ sent: boolean; message: string }>('/auth/forgot-tenant', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  verifyForgotTenant: (body: { email: string; code: string }) =>
    apiFetch<{ verified: boolean; message: string }>('/auth/verify-forgot-tenant', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  me: () => apiFetch<{ user: User }>('/auth/me'),

  listApplications: () => apiFetch<{ applications: Application[] }>('/applications'),

  createApplication: (body: {
    name: string;
    description?: string;
    environment: string;
    ownerTeam: string;
    repoUrl?: string;
  }) =>
    apiFetch<{ application: Application }>('/applications', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateApplicationRepo: (appId: string, repoUrl: string) =>
    apiFetch<{ application: Application }>(`/applications/${appId}/repo`, {
      method: 'PATCH',
      body: JSON.stringify({ repoUrl }),
    }),

  createIntegration: (
    appId: string,
    body: { name: string; type: string; endpointUrl: string; bearerToken?: string }
  ) =>
    apiFetch<{ integration: unknown }>(`/applications/${appId}/integrations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  validateIntegration: (integrationId: string) =>
    apiFetch<{ integration: unknown; httpStatus: number }>(`/integrations/${integrationId}/validate`, {
      method: 'POST',
    }),

  detectIncidents: (appId: string) =>
    apiFetch<{ checkedServices: string[]; findingsCount: number }>(`/applications/${appId}/detect`, {
      method: 'POST',
    }),

  listIncidents: () => apiFetch<{ incidents: Incident[] }>('/incidents'),

  getIncident: (id: string) => apiFetch<{ incident: Incident }>(`/incidents/${id}`),

  investigateIncident: (id: string) =>
    apiFetch<{ incident: Incident }>(`/incidents/${id}/investigate`, {
      method: 'POST',
    }),

  listRemediations: () => apiFetch<{ remediations: RemediationRequest[] }>('/remediations'),

  evaluatePolicy: (id: string) =>
    apiFetch<{ remediation: RemediationRequest }>(`/remediations/${id}/evaluate-policy`, {
      method: 'POST',
    }),

  approveRemediation: (id: string, reason: string) =>
    apiFetch<{ remediation: RemediationRequest }>(`/remediations/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  rejectRemediation: (id: string, reason: string) =>
    apiFetch<{ remediation: RemediationRequest }>(`/remediations/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  executeRemediation: (id: string, dryRun: boolean) =>
    apiFetch<{ remediation: RemediationRequest; incident: Incident; verification: unknown }>(
      `/remediations/${id}/execute`,
      {
        method: 'POST',
        body: JSON.stringify({ dryRun }),
      }
    ),

  listAuditLogs: () => apiFetch<{ logs: AuditLog[] }>('/audit'),

  verifyAuditChain: () =>
    apiFetch<{ valid: boolean; checkedCount: number; brokenAtSequence?: number; reason?: string }>(
      '/audit/verify'
    ),

  getApplicationGraph: (appId: string) =>
    apiFetch<GraphTopology>(`/applications/${appId}/graph`),

  seedApplicationGraph: (appId: string) =>
    apiFetch<{ neo4j: { nodes: number }; qdrant_upserted: number }>(`/applications/${appId}/graph/seed`, {
      method: 'POST',
    }),

  queryApplicationGraph: (
    appId: string,
    body: { query: string; mode: 'vector_only' | 'graph_only' | 'hybrid'; service_names?: string[] }
  ) =>
    apiFetch<{
      mode: string;
      merged_evidence: GraphRagMergedItem[];
      vector_results: Array<Record<string, unknown>>;
      graph_results: Array<Record<string, unknown>>;
    }>(`/applications/${appId}/graph/query`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  addApplicationGraphEdge: (
    appId: string,
    body: {
      sourceName: string;
      sourceType: 'Service' | 'Database' | 'Container' | 'Deployment';
      relationship: 'CONNECTS_TO' | 'DEPENDS_ON' | 'DEPLOYED_TO';
      targetName: string;
      targetType: 'Service' | 'Database' | 'Container' | 'Deployment';
    }
  ) =>
    apiFetch<{ source: string; relationship: string; target: string }>(`/applications/${appId}/graph/edge`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getApplicationTelemetry: (appId: string, logQuery?: string, lookbackSeconds = 900) => {
    const params = new URLSearchParams();
    if (logQuery) params.set('logQuery', logQuery);
    params.set('lookbackSeconds', String(lookbackSeconds));
    return apiFetch<TelemetrySnapshot>(`/applications/${appId}/telemetry?${params.toString()}`);
  },
};
