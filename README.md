# Autonomous AI SRE Agent — GraphRAG-Powered Incident Detection, Root-Cause Analysis & Controlled Remediation

An end-to-end, security-hardened **Autonomous Site Reliability Engineering (SRE) Platform** that connects to authorized applications and their existing observability integrations, detects incidents using deterministic thresholds and Scikit-learn anomaly detection, investigates root causes with **LangGraph** and **Hybrid GraphRAG (Neo4j + Qdrant)**, enforces deterministic policy and 4-role human approvals, executes scoped actions via an isolated **HMAC-signed** runner, and independently verifies recovery before resolving incidents.

---

## Table of Contents
1. [Problem Statement & Vision](#1-problem-statement--vision)
2. [Strict Scope Boundary (Module A Removed)](#2-strict-scope-boundary-module-a-removed)
3. [System Architecture & Component Boundaries](#3-system-architecture--component-boundaries)
4. [Technology Stack](#4-technology-stack)
5. [Repository Structure](#5-repository-structure)
6. [End-to-End Incident Lifecycle](#6-end-to-end-incident-lifecycle)
7. [GraphRAG Architecture (Neo4j + Qdrant)](#7-graphrag-architecture-neo4j--qdrant)
8. [Security Architecture & 4-Role RBAC](#8-security-architecture--4-role-rbac)
9. [Independent Sample E-Commerce App & Fault Injection](#9-independent-sample-e-commerce-app--fault-injection)
10. [Provider-Independent LLM & Embedding Configuration](#10-provider-independent-llm--embedding-configuration)
11. [Complete Setup & Run Guide (Windows PowerShell)](#11-complete-setup--run-guide-windows-powershell)
12. [Monitoring Custom Apps (MERN, Next.js, etc.)](#12-monitoring-custom-apps-mern-nextjs-etc)
13. [Automated Testing & Verified Results](#13-automated-testing--verified-results)
14. [Detailed Documentation](#14-detailed-documentation)

---

## 1. Problem Statement & Vision

Modern distributed applications emit metrics, logs, traces, and health signals across multiple tools, making incident triage slow and error-prone. Simply connecting an LLM to raw logs ("vector-only RAG chatbot") fails in production because:
- Vector search alone lacks **structural topology** (which service depends on which database or downstream API).
- Unsanitized logs expose **secrets** and **prompt-injection** risks to external LLM APIs.
- Allowing an AI agent to run arbitrary commands or self-approve fixes creates severe **security and reliability hazards**.

**Autonomous AI SRE Agent** solves this with:
- **Authoritative Control Plane (`backend/`):** Owns all PostgreSQL state, 4-role RBAC, tenant isolation, SSRF validation, key-versioned secret encryption, policy gates, and tamper-evident audit logs.
- **Stateless AI & GraphRAG Engine (`ai-engine/`):** Combines Prometheus/Loki/Tempo/health readers, threshold + Scikit-learn `IsolationForest` detection, LangGraph orchestration, Neo4j multi-hop graph traversal, Qdrant runbook retrieval, and independent recovery verification.
- **Isolated Remediation Executor (`remediation-executor/`):** Separate process accepting only `HMAC-SHA256` signed, allowlisted, policy-approved jobs with sandbox `dryRun` support.

---

## 2. Strict Scope Boundary (Module A Removed)

**Module A (Auto-Observability Engine) has been permanently removed from this project.**

This platform **never** performs:
- Automatic observability discovery or telemetry-gap analysis
- Automatic instrumentation or OpenTelemetry agent injection
- Automatic package installation (`npm install` / `pip install`) on monitored targets
- Automatic modification of monitored application source code or configuration

All telemetry is consumed **strictly read-only** from integrations explicitly registered by authorized users (`PROMETHEUS`, `LOKI`, `TEMPO`, `JAEGER`, `HEALTH_CHECK`, `DEPLOYMENT_WEBHOOK`, `ALERT_WEBHOOK`).

---

## 3. System Architecture & Component Boundaries

```text
+-----------------------------------------------------------------------------+
|                FRONTEND (React 18 + TS + Vite + Tailwind :5173)             |
|  Overview | Applications | Incidents & RCA | Vertical GraphRAG | Approvals  |
+--------------------------------------+--------------------------------------+
                                       | HTTPS / REST (JWT Bearer)
                                       v
+-----------------------------------------------------------------------------+
|       AUTHORITATIVE BACKEND (Node.js + Express + TS + Prisma :4000)         |
|  - Single Owner of PostgreSQL & Incident State Machine                      |
|  - 4-Role RBAC (ADMIN, SRE_ENGINEER, APPROVER, VIEWER) & Tenant Isolation   |
|  - SSRF Validator | AES-256-GCM Key Rotation | SHA-256 Audit Hash Chain     |
|  - Deterministic Policy Gate & Allowlist | Redis + BullMQ Job Queues        |
+-------+------------------------------+------------------------------+-------+
        | X-Internal-Token             | BullMQ / Redis               | X-Executor-Token
        v                              v                              | + HMAC-SHA256
+-------------------------+   +------------------+                    v
| AI ENGINE (Python/Fast) |   | Redis (:6379)    |   +------------------------+
| - Stateless (:8000)     |   | - Idempotency    |   | REMEDIATION EXECUTOR   |
| - Threshold + Sklearn   |   | - Bounded Retries|   | - Isolated (:8080)     |
| - LangGraph Workflow    |   +------------------+   | - Action & Target      |
| - Secret/Injection Guard|                          |   Allowlists Only      |
| - GraphRAG (Neo4j+Qdrnt)|                          | - Sandbox Dry-Run      |
| - Recovery Verifier     |                          +-----------+------------+
+---+--------+-------+----+                                      |
    |        |       |                                           |
    v        v       v                                           |
+-------+ +------+ +-------------------+                         |
| Neo4j | |Qdrant| | Read-Only Sources |                         |
|(:7687)| |(:6333)| | Prom/Loki/Tempo/  |                         |
+-------+ +------+ | Health Endpoints  |                         |
                   +---------+---------+                         |
                             ^                                   |
                             |                                   v
+----------------------------+------------------------------------------------+
|       INDEPENDENT SAMPLE E-COMMERCE APP (sample-app/ :5001–:5004)           |
|  sample-login | sample-product | sample-payment | sample-order | Postgres   |
+-----------------------------------------------------------------------------+
```

### Component Boundaries

| Component | Port | Authoritative Responsibilities | Forbidden Actions |
| :--- | :--- | :--- | :--- |
| **`frontend/`** | `5173` | Dashboard UI, integration forms, RCA viewer, vertical GraphRAG canvas, approval workbench, audit verifier | Never queries DBs, Neo4j, Qdrant, or LLMs directly |
| **`backend/`** | `4000` | PostgreSQL system of record, JWT auth, RBAC, tenant isolation, SSRF checks, encryption/key rotation, policy gate, approvals, audit chain | Never executes shell commands or bypasses policy checks |
| **`ai-engine/`** | `8000` | Read-only telemetry polling, ML anomaly detection, LangGraph + GraphRAG investigation, secret/injection sanitization, recovery verification | Never mutates PostgreSQL records; never executes remediations |
| **`remediation-executor/`** | `8080` | Verifies `X-Executor-Token` + `HMAC-SHA256`, enforces allowlists, runs dry-run or scoped recovery | Never accepts unsigned requests or arbitrary shell/DB commands |
| **`sample-app/`** | `5001–5004` | Independent 4-service e-commerce app with explicit `/metrics`, `/health`, OTLP traces, and fault injection | Runs completely separate from platform databases |

---

## 4. Technology Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, Lucide Icons
- **Main Backend:** Node.js, Express, TypeScript, Prisma ORM, PostgreSQL 16, Redis 7, BullMQ, Zod, Vitest
- **AI Engine & Executor:** Python, FastAPI, Pydantic, LangGraph, Scikit-learn (`StandardScaler` + `IsolationForest`), NumPy, HTTPX, Pytest
- **GraphRAG:** Neo4j 5 (Cypher), Qdrant (Cosine Vector Search), Independent Chat LLM & Embedding Adapters
- **Observability Stack:** Prometheus, Grafana Loki, Grafana Tempo (stored OpenTelemetry traces), OpenTelemetry Collector, Grafana
- **Containers:** Docker & Docker Compose

---

## 5. Repository Structure

```text
autonomous-ai-sre-agent/
├── frontend/
│   ├── src/
│   │   ├── components/         # Layout shell & navigation
│   │   ├── pages/              # Login, Dashboard, Applications, Incidents, GraphRAG, Approvals, Audit
│   │   ├── services/           # Typed REST API client
│   │   └── types/              # TypeScript domain interfaces
│   └── package.json
├── backend/
│   ├── prisma/schema.prisma    # Tenant, User, RefreshToken, Application, Integration, Incident, RemediationRequest, AuditLog
│   ├── src/
│   │   ├── config/             # Zod-validated env & key-versioned encryption keys
│   │   ├── middleware/         # JWT authenticate, 4-role RBAC, errorHandler
│   │   ├── modules/            # auth, users, applications, integrations, incidents, remediation, audit, security
│   │   └── shared/             # crypto (AES-256-GCM), ssrf, jwt, prisma, queue (BullMQ)
│   └── tests/                  # Vitest security & state-machine tests (15 tests)
├── ai-engine/
│   ├── app/
│   │   ├── detection/          # Threshold rules + Scikit-learn IsolationForest
│   │   ├── graph_rag/          # Neo4j store, Qdrant store, hybrid retriever, Recall@K/MRR benchmark
│   │   ├── investigation/      # Fact vs. Hypothesis schemas
│   │   ├── llm/                # Independent Chat LLM & Embedding adapters
│   │   ├── security/           # SSRF guard, internal token auth, secret redaction & injection sanitizer
│   │   ├── telemetry/          # Read-only Prometheus, Loki, Tempo, and health-check clients
│   │   ├── verification/       # Independent recovery verifier
│   │   └── workflows/          # 4-node LangGraph investigation state machine
│   └── tests/                  # Pytest detection, GraphRAG, security & LangGraph tests (10 tests)
├── remediation-executor/
│   ├── app/main.py             # Isolated HMAC-SHA256 + allowlist executor
│   └── tests/                  # Pytest security & dry-run tests (3 tests)
├── sample-app/
│   ├── database/init.sql       # E-commerce PostgreSQL schema & seed data
│   ├── services/               # common/, login/, product/, payment/, order/
│   ├── fault-injection/        # inject-fault.ps1 (7 safe fault scenarios + reset)
│   └── docker-compose.yml      # Independent sample application stack
├── infrastructure/             # Prometheus, Loki, Tempo, OTel Collector, Grafana, Postgres init configs
├── docs/                       # Architecture, API, Security, GraphRAG, Evaluation docs
├── docker-compose.yml          # Platform data & observability infrastructure
├── .env.example
└── README.md
```

---

## 6. End-to-End Incident Lifecycle

1. **Onboarding & Validation:** `ADMIN` or `SRE_ENGINEER` registers an application and adds existing telemetry endpoints (`PROMETHEUS`, `LOKI`, `TEMPO`, `HEALTH_CHECK`). `backend/` validates URLs against SSRF, encrypts any credentials with AES-256-GCM (`keyVersion`), and probes connectivity.
2. **Detection:** Triggering detection (`POST /api/v1/applications/:appId/detect`) queries `ai-engine/` to evaluate threshold rules (`health_status == 0`, `http_5xx_rate >= 0.05`, `p95_latency_ms >= 800`, `cpu >= 85%`, `memory >= 90%`) and Scikit-learn `IsolationForest` (after 20 baseline samples). `backend/` authoritatively creates deduplicated `Incident` records (`OPEN`).
3. **LangGraph + GraphRAG Investigation:** `POST /api/v1/incidents/:id/investigate` transitions the incident to `INVESTIGATING` and runs the 4-node LangGraph workflow:
   - `collect_telemetry` -> `retrieve_graphrag` -> `sanitize_evidence` -> `synthesize_report`
   - Outputs **Observed Facts**, **Evidence-Backed Hypotheses** (with exact evidence IDs), **Alternative Explanations**, **Missing Evidence**, and **Proposed Remediations** (`PENDING_POLICY`).
4. **Deterministic Policy Gate:** `POST /api/v1/remediations/:id/evaluate-policy` checks the action and target against allowlists and transitions restricted actions to `PENDING_APPROVAL`.
5. **Human Approval:** `APPROVER` or `ADMIN` explicitly approves (`APPROVED`) or rejects (`REJECTED` -> `ESCALATED`).
6. **Sandbox Dry-Run & Isolated Execution:** `POST /api/v1/remediations/:id/execute` supports `{ dryRun: true }` first, then `{ dryRun: false }`, dispatching an `HMAC-SHA256` signed request to `remediation-executor/`.
7. **Independent Verification & Escalation:** `ai-engine/` verifies `/health` and Prometheus metrics after execution. `backend/` transitions the incident to `RESOLVED` **only** if all checks pass; otherwise it stops retries and marks `ESCALATED`.

---

## 7. GraphRAG Architecture (Neo4j + Qdrant)

- **Neo4j Entities (11):** `Application`, `Service`, `Database`, `Container`, `Deployment`, `Incident`, `Error`, `RootCause`, `Resolution`, `MetricRef`, `TraceRef`.
- **Neo4j Relationships (8):** `CONTAINS`, `CONNECTS_TO`, `DEPENDS_ON`, `DEPLOYED_TO`, `AFFECTED`, `OBSERVED_ERROR`, `PROBABLE_CAUSE`, `RESOLVED_BY`.
- **Qdrant Collection (`sre_knowledge`):** Stores SRE runbook chunks and incident summaries with `tenant_id`, `application_id`, `source`, `access_scope`, and `timestamp` metadata.
- **Retrieval Modes:** Supports `vector_only`, `graph_only`, and `hybrid` retrieval, with a Recall@K and MRR evaluation harness in [benchmark.py](ai-engine/app/graph_rag/evaluation/benchmark.py).
- **Interactive Vertical Graph UI:** The **GraphRAG Graph** page renders a vertical top-to-bottom SVG graph with a **Node Inspector**, **Connect Application Modules, APIs & Databases** builder, and **Hybrid Retrieval Explorer**.

---

## 8. Security Architecture & 4-Role RBAC

| Role | Capabilities |
| :--- | :--- |
| **`ADMIN`** | Full tenant access, user creation across all 4 roles, key rotation (`/api/v1/security/rotate-keys`), all SRE & Approver actions |
| **`SRE_ENGINEER`** | Register apps/integrations, validate connectivity, run detection & investigations, evaluate policy, execute approved remediations |
| **`APPROVER`** | Approve or reject `PENDING_APPROVAL` remediation requests; transition incidents |
| **`VIEWER`** | Read-only access to Overview, Applications, Incidents & RCA, GraphRAG Graph, Approvals, and Audit Chain |

**Key Security Controls:**
- **Multi-Store Tenant Isolation:** Enforced on every query in PostgreSQL (`tenantId`), Neo4j (`$tenant_id`), and Qdrant (`Filter` on `tenant_id` & `access_scope`).
- **SSRF Defense:** Blocks non-HTTP schemes, embedded credentials, redirects, loopback/RFC1918/cloud-metadata IPs (`169.254.169.254`), except hosts explicitly allowlisted in `SSRF_ALLOWED_LOCAL_HOSTS`.
- **Key-Versioned Encryption:** AES-256-GCM using `ENCRYPTION_KEYS_JSON` + `ACTIVE_KEY_VERSION` outside PostgreSQL.
- **Tamper-Evident Audit Log:** Sequential `SHA-256` hash chain over recursively canonicalized JSON (`canonicalizeJson`), verifiable via `GET /api/v1/audit/verify`.
- **Sanitization:** Redacts Bearer tokens, passwords, JWTs, and DB DSNs and neutralizes prompt-injection patterns before LLM calls.

---

## 9. Independent Sample E-Commerce App & Fault Injection

`sample-app/` runs independently on Docker Compose (`sample-login :5001`, `sample-product :5002`, `sample-payment :5003`, `sample-order :5004`, `sample-postgres :5435`) with explicit `/metrics`, `/health`, JSON logs, and OTLP trace export.

Use `sample-app/fault-injection/inject-fault.ps1` to safely trigger and reset scenarios:

```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT

# Trigger any scenario: high_latency, db_pool_exhaustion, crash, http_500, db_unavailable, high_cpu, failed_deployment
.\sample-app\fault-injection\inject-fault.ps1 -Service product -Scenario failed_deployment
.\sample-app\fault-injection\inject-fault.ps1 -Service product -Scenario high_latency -LatencyMs 2000
.\sample-app\fault-injection\inject-fault.ps1 -Service product -Scenario http_500 -Http500Rate 0.8

# Restore healthy state
.\sample-app\fault-injection\inject-fault.ps1 -Service product -Scenario reset
```

---

## 10. Provider-Independent LLM & Embedding Configuration

Chat LLM and Embedding configurations are **completely independent** in `.env`:

- **Chat LLM (`LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL`):**
  - **Groq / OpenAI / Gemini OpenAI-compatible / Ollama:** Set `LLM_PROVIDER=openai_compatible`, `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_API_KEY`.
  - **Offline / No API Key:** Leave `LLM_API_KEY` empty to use `DeterministicFallbackChatAdapter` (zero external calls).
- **Embeddings (`EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_API_KEY`, `EMBEDDING_DIMENSION`):**
  - Defaults to `local_sentence_transformers` / `LocalFeatureHashEmbeddingAdapter` (384-dim, zero external cost), or switch to `openai_compatible` independently of Chat LLM.

---

## 11. Complete Setup & Run Guide (Windows PowerShell)

### Step 1: Environment & Infrastructure Stack
```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT
Copy-Item .env.example .env
# Update passwords, ENCRYPTION_KEYS_JSON, and optional LLM_* settings in .env
docker compose up -d
docker compose ps
```

### Step 2: Independent Sample E-Commerce App
```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\sample-app
docker compose up -d --build
docker compose ps
```

### Step 3: Authoritative Backend (`:4000`)
```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\backend
Copy-Item ..\.env .env -Force
npm install
npx prisma migrate dev --name init_sre_core
npm run dev
```

### Step 4: Stateless AI Engine (`:8000`)
```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\ai-engine
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Step 5: Isolated Remediation Executor (`:8080`)
```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\remediation-executor
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8080 --reload
```

### Step 6: Frontend Dashboard (`:5173`)
```powershell
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\frontend
npm install
npm run dev
```
Open **`http://localhost:5173`**, register a tenant (or sign in), and explore **Overview**, **Applications**, **Incidents & RCA**, **GraphRAG Graph**, **Approvals & Exec**, and **Audit Chain**.

---

## 11b. Production Container Deployment (Single Command)

Production `Dockerfile`s are included for `backend/`, `ai-engine/`, `remediation-executor/`, and `frontend/` (Nginx).

1. Configure strong production secrets in `.env` (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEYS_JSON`, `EXECUTOR_SIGNING_SECRET`, `AI_ENGINE_INTERNAL_TOKEN`, `REMEDIATION_EXECUTOR_TOKEN`, `FRONTEND_ORIGIN`, `VITE_API_BASE_URL`).
2. Build and launch the full platform:
   ```powershell
   Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT
   docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
   ```
3. *(Recommended)* In PostgreSQL, revoke `UPDATE` and `DELETE` privileges on `"AuditLog"` for the application database role to enforce append-only storage at the database layer.

---

## 12. Monitoring Custom Apps (MERN, Next.js, etc.)

1. Go to **Applications** -> register your app (e.g., `my-nextjs-app`).
2. Add a `HEALTH_CHECK` integration pointing to your deployed `/api/health` or non-redirecting `200 OK` endpoint (plus `PROMETHEUS`, `LOKI`, `TEMPO` if available) and click **Validate**.
3. Go to **GraphRAG Graph** -> select your app -> use **Connect Application Modules, APIs & Databases** to model your architecture (e.g., `frontend -> api -> mongodb`) in Neo4j without modifying your app's code.

---

## 13. Automated Testing & Verified Results

```powershell
# 1. Backend (TypeScript build + Vitest: 5 files, 15 tests)
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\backend
npm run build; npm test

# 2. AI Engine (Pytest: 10 tests)
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\ai-engine
.\.venv\Scripts\python.exe -m pytest -v

# 3. Remediation Executor (Pytest: 3 tests)
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\remediation-executor
.\.venv\Scripts\python.exe -m pytest -v

# 4. Frontend (TypeScript + Vite production build)
Set-Location d:\PROJECTS\AUTONOMOUS_AI_SRE_AGENT\frontend
npm run build
```

---

## 14. Detailed Documentation

- [Phase 0 Architecture](docs/architecture/phase-0-architecture.md)
- [API Reference](docs/api/api-reference.md)
- [Security Model](docs/security/security-model.md)
- [GraphRAG Architecture](docs/graphrag/graphrag-architecture.md)
- [Evaluation Methodology](docs/evaluation/evaluation-methodology.md)

---

## 15. Environment Variables Reference

| Variable | Purpose |
| :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string for Prisma ORM |
| `REDIS_URL` | Redis connection string for BullMQ queues & idempotency |
| `NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD` | Neo4j GraphRAG knowledge graph connection |
| `QDRANT_URL`, `QDRANT_API_KEY` | Qdrant vector database connection |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Signing secrets for short-lived access and refresh JWTs |
| `ACTIVE_KEY_VERSION`, `ENCRYPTION_KEYS_JSON` | AES-256-GCM key map (64-char hex keys) for secret encryption & rotation |
| `SSRF_ALLOWED_LOCAL_HOSTS` | Explicit allowlist of local/Docker hostnames permitted during SSRF checks |
| `AI_ENGINE_INTERNAL_TOKEN` | Shared internal auth header (`X-Internal-Token`) between `backend` and `ai-engine` |
| `REMEDIATION_EXECUTOR_TOKEN`, `EXECUTOR_SIGNING_SECRET` | Internal token + `HMAC-SHA256` secret for `remediation-executor` |
| `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL` | Independent Chat LLM configuration |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `EMBEDDING_API_KEY`, `EMBEDDING_DIMENSION` | Independent Embedding configuration |
| `VITE_API_BASE_URL`, `FRONTEND_ORIGIN` | Frontend API URL and backend CORS origin |

