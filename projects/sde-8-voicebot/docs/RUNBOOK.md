# Academia AI Voice Co-Pilot (Team SDE-8) — Operational Runbook

This operational runbook provides guidance for running, configuring, monitoring, maintaining, and troubleshooting the **Backend & Session Management Service** of the Academia AI Voice Co-Pilot.

---

## 1. System Overview & Architecture

The SDE-8 Backend provides the core session lifecycle management, real-time event streaming via Server-Sent Events (SSE), gateway integration for multimodal turns (Audio, Transcription, Reasoning, Workflow Tools), and strict privacy/security boundaries.

```
+-----------------------------------------------------------------------------------+
|                                 Client Request                                    |
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼
+-----------------------------------------------------------------------------------+
| Middlewares: Request-ID & Correlation-ID (UUIDv4)                                 |
|              CORS & Strict Local Authorization Boundary (Loopback 127.0.0.1/::1)   |
|              Sliding-Window Rate Limiter (HTTP 429)                               |
|              Structured Logging (Log Hygiene Redaction)                           |
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼
+-----------------------------------------------------------------------------------+
| Express Routers: Health & Readiness (/health, /ready, /health/ready)              |
|                  Session Lifecycle & Context (/api/v1/sessions)                   |
|                  Server-Sent Events Stream (/api/v1/sessions/:id/events)          |
|                  Multimodal Turn Interaction (/api/v1/sessions/:id/interact)      |
+-----------------------------------------------------------------------------------+
                                         │
                                         ▼
+-----------------------------------------------------------------------------------+
| Services & Gateways:                                                              |
|   - SessionService: 7-State FSM (created, active, paused, stopping,              |
|                     completed, failed, expired) & Monotonic Event Buffer          |
|   - AudioGateway: Audio PCM chunk capture, verification & synthesis               |
|   - TranscriptionGateway: Speech-to-text inference with mock prompts             |
|   - ReasoningGateway: Intent classification & Category C approval gating         |
|   - WorkflowGateway: Safe execution engine (calculator, file search)             |
+-----------------------------------------------------------------------------------+
```

---

## 2. Environment Configuration & Safe Defaults

The application is built around the **zero-secrets, safe-mock-first** design principle. By default, it requires **zero API keys or credentials** to boot, run, and pass 100% of the test suite.

| Variable | Type | Default | Description |
|---|---|---|---|
| `PORT` | number | `3000` | Port for Express HTTP server |
| `NODE_ENV` | string | `development` | Runtime environment (`development`, `production`, `test`) |
| `MOCK_MODE` | boolean | `true` | Enable mock responses for LLM, audio & STT |
| `STRICT_LOCAL_AUTH`| boolean | `false` | When true, enforces token/API-key on non-health routes |
| `AUTH_TOKEN` | string | `mock-token-sde8` | Expected Bearer token when `STRICT_LOCAL_AUTH=true` |
| `API_KEY` | string | `mock-key-sde8` | Expected `X-API-Key` header when `STRICT_LOCAL_AUTH=true` |
| `RATE_LIMIT_WINDOW_MS` | number | `60000` | Sliding window duration in milliseconds (default 1 min) |
| `RATE_LIMIT_MAX_REQUESTS` | number | `120` | Max requests per window per IP |
| `SESSION_INACTIVITY_TIMEOUT_MS` | number | `1800000` | Inactivity expiry period (30 minutes) |
| `MAX_PAYLOAD_SIZE` | string | `10mb` | JSON and URL-encoded body limit |

---

## 3. Standard Operational Procedures (SOPs)

### 3.1 Fresh Clone & Verification Check
From a fresh clone of the repository, execute:
```bash
cd projects/sde-8-voicebot
npm install
npm run clean-check
```
This automated preflight script verifies TypeScript types, runs the test suite, boots the server on an ephemeral port, verifies `/health` and `/ready`, and shuts down cleanly.

### 3.2 Development Server
Start the development server with hot reload:
```bash
cd projects/sde-8-voicebot
npm run dev
```

### 3.3 Production Build & Execution
```bash
cd projects/sde-8-voicebot
npm run build
npm start
```

### 3.4 Running the Module Launcher
Run the launcher script to verify all underlying gateways (Audio, Transcription, Reasoning, Workflow):
```bash
cd projects/sde-8-voicebot
npm run launcher
```

### 3.5 Multimodal Interaction Demo
Run the end-to-end interactive demo demonstrating happy path turns, calculation reasoning, and failure handling:
```bash
cd projects/sde-8-voicebot
npm run demo
```

---

## 4. Health & Readiness Monitoring

### 4.1 Liveness Probe
- **Endpoint:** `GET /health`
- **Success Response (200 OK):**
  ```json
  {
    "status": "UP",
    "uptime": 245.12,
    "timestamp": "2026-11-23T18:00:00.000Z",
    "version": "1.0.0"
  }
  ```
- **Operational Rule:** Use this probe for process liveness. If `/health` fails or times out, the container/process supervisor should restart the instance.

### 4.2 Readiness Probe
- **Endpoint:** `GET /ready` (or `GET /health/ready`)
- **Success Response (200 OK):**
  ```json
  {
    "status": "READY",
    "timestamp": "2026-11-23T18:00:00.000Z",
    "checks": {
      "memory": "UP",
      "uptime": "UP"
    }
  }
  ```
- **Failure Response (503 Service Unavailable):**
  Triggered if heap memory exceeds 90% allocation or sub-gateways report degraded status.

---

## 5. Incident Response Playbooks

### Playbook 1: HTTP 429 Rate Limit Exceeded
- **Symptom:** Clients receive `429 RATE_LIMIT_EXCEEDED` with response header `Retry-After: <seconds>`.
- **Diagnostic Steps:**
  1. Check structured logs for `statusCode: 429` and group by `ip`.
  2. Verify whether an automated client or rogue script is flooding requests.
- **Remediation:**
  - If load is legitimate traffic, increase `RATE_LIMIT_MAX_REQUESTS` in `.env` or set `RATE_LIMIT_WINDOW_MS`.
  - Ensure client implements exponential backoff honoring the `Retry-After` header.

### Playbook 2: HTTP 403 SENSITIVE_TOOL_NOT_APPROVED (Category C Approval Stalls)
- **Symptom:** `/api/v1/sessions/:id/interact` returns 403 `SENSITIVE_TOOL_NOT_APPROVED`.
- **Diagnostic Steps:**
  1. Look at `details_redacted.tool` in the error envelope.
  2. The reasoning engine determined the user prompt attempted a sensitive operation (e.g. `modify_file`, `delete_resource`, `terminal_exec`).
- **Remediation:**
  - According to PRD security requirements, sensitive tools require explicit user consent.
  - The client must prompt the human user and resubmit the interaction with `userApprovalGranted: true`.

### Playbook 3: SSE Disconnection & Reconnection
- **Symptom:** Client connection to `/api/v1/sessions/:id/events` drops due to network hiccup.
- **Diagnostic Steps:**
  1. Inspect client-side EventSource `onerror`.
  2. Verify if session is still alive or reached terminal state (`completed`, `failed`, `expired`).
- **Remediation:**
  - Reconnect by supplying `Last-Event-ID: <sequence>` header or query parameter `?since=<sequence>`.
  - The session event buffer replays all intermediate events in exact order with zero duplicates and zero gaps.

### Playbook 4: HTTP 403 Forbidden on Local Boundary
- **Symptom:** Requests return `403 FORBIDDEN` with message `"Requests from outside local network boundary are forbidden"`.
- **Diagnostic Steps:**
  1. Check incoming IP in structured log (`req.ip`).
  2. If running behind a reverse proxy (e.g., NGINX, Cloudflare), Express may perceive the proxy IP rather than loopback.
- **Remediation:**
  - Ensure requests originate from localhost (`127.0.0.1`, `::1`, `localhost`).
  - If reverse proxying is required, configure Express `trust proxy` or set `STRICT_LOCAL_AUTH=false` for non-production environments.

### Playbook 5: Session Inactivity Timeout
- **Symptom:** Client receives `409 ILLEGAL_TRANSITION` when attempting to interact with an older session.
- **Diagnostic Steps:**
  1. Query `GET /api/v1/sessions/:id` to check the current status.
  2. If status is `expired`, the session exceeded `SESSION_INACTIVITY_TIMEOUT_MS` (default 30 mins) without user activity.
- **Remediation:**
  - Create a new session via `POST /api/v1/sessions`. Sessions in terminal states (`completed`, `failed`, `expired`) cannot be revived.

---

## 6. Log Hygiene & Privacy Audit Standards

All logs emitted by this service conform to strict student/user privacy standards.

### 6.1 Scrubbed Fields
The structured logger automatically inspects and replaces all sensitive data keys and payloads with `'[REDACTED]'`:
- **Audio payloads:** `audio`, `audioBuffer`, `chunkBase64`
- **Visual data:** `screen`, `screenCapture`, `visibleContentSnippet`
- **Text & Transcripts:** `transcript`, `transcription`
- **Secrets & Credentials:** `password`, `token`, `tokens`, `apiKey`, `secret`, `authorization`, `cookie`, `credential`

### 6.2 Error Envelopes
On any caught or uncaught error, the error handler:
1. Emits a typed error envelope:
   ```json
   {
     "code": "ERROR_CODE",
     "message_safe_for_user": "Sanitized user-facing message",
     "retryable": false,
     "correlation_id": "uuid-v4",
     "details_redacted": {}
   }
   ```
2. **Never returns stack traces** (`res.body.stack` is undefined in all environments).
3. Verifiable at any time via:
   ```bash
   npm test tests/unit/log-hygiene.test.ts
   ```

---

## 7. Known Limitations & Roadmap

1. **In-Memory Session Store:** Session state and event buffers are persisted in-memory. Restarting the process resets active sessions. For multi-node deployments, an external state store (e.g., Redis pub/sub) should be integrated.
2. **Mock Mode Defaults:** External LLM and speech inference APIs run in safe mock mode without incurring API costs. Transitioning to live production backends simply requires setting `MOCK_MODE=false` and furnishing provider credentials in `.env`.
