export type Role = 'ADMIN' | 'SRE_ENGINEER' | 'APPROVER' | 'VIEWER';

export interface User {
  id: string;
  tenantId: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface Integration {
  id: string;
  name: string;
  type: string;
  endpointUrl: string;
  status: 'PENDING' | 'CONNECTED' | 'FAILED';
  isReadOnly: boolean;
  lastCheckedAt?: string | null;
  lastError?: string | null;
}

export interface Application {
  id: string;
  name: string;
  description?: string | null;
  environment: string;
  ownerTeam: string;
  repoUrl?: string | null;
  integrations: Integration[];
}

export interface HypothesisItem {
  hypothesis: string;
  confidence: number;
  supporting_evidence_ids: string[];
  contradicting_evidence_ids: string[];
}

export interface InvestigationReport {
  incident_id: string;
  observed_facts: string[];
  hypotheses: HypothesisItem[];
  alternative_explanations: string[];
  missing_evidence: string[];
  graph_evidence?: Array<Record<string, unknown>>;
  vector_evidence?: Array<Record<string, unknown>>;
  prompt_injection_detected: boolean;
  llm_usage: {
    provider: string;
    model: string;
    total_tokens: number;
    latency_ms: number;
  };
}

export interface GraphNode {
  id: string;
  type: string;
  label: string;
  properties: Record<string, unknown>;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
}

export interface GraphTopology {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphRagMergedItem {
  id: string;
  source_type: 'vector' | 'graph';
  title: string;
  content: string;
  score: number;
  provenance: Record<string, unknown>;
}

export interface RouteMetric {
  service: string;
  path: string;
  total_requests: number;
  errors_5xx: number;
  p95_latency_ms: number;
}

export interface TimeSeriesPoint {
  t: number;
  v: number;
}

export interface TelemetrySnapshot {
  services: Record<
    string,
    {
      health_status?: number;
      http_5xx_rate?: number;
      p95_latency_ms?: number;
      active_faults?: number;
    }
  >;
  routes: RouteMetric[];
  timeseries?: {
    request_rate: Record<string, TimeSeriesPoint[]>;
    p95_latency_ms: Record<string, TimeSeriesPoint[]>;
    error_rate_pct: Record<string, TimeSeriesPoint[]>;
  };
  logs: Array<{
    timestamp_ns: string;
    labels: Record<string, string>;
    line: string;
  }>;
  health_checks: Array<{
    name: string;
    url: string;
    status_code: number;
    healthy: boolean;
    body_snippet: string;
  }>;
  errors: string[];
}

export interface RemediationRequest {
  id: string;
  incidentId: string;
  actionName: string;
  targetService: string;
  riskLevel: string;
  prerequisites: string[];
  rollbackNotes: string;
  status: string;
  decisionReason?: string | null;
  executionResult?: Record<string, unknown> | null;
  createdAt: string;
}

export interface Incident {
  id: string;
  applicationId: string;
  title: string;
  description: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  status: string;
  affectedServices: string[];
  detectedAt: string;
  resolvedAt?: string | null;
  investigationResult?: InvestigationReport | null;
  verificationResult?: {
    verified: boolean;
    summary: string;
    checks: Array<{ source: string; target: string; passed: boolean; detail: string }>;
  } | null;
  remediations?: RemediationRequest[];
}

export interface AuditLog {
  id: string;
  sequence: number;
  actorId?: string | null;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  entryHash: string;
  prevHash: string;
  createdAt: string;
}
