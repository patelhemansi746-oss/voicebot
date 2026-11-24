# SDE-8 Voicebot: Backend & Sessions (Weeks 1–4 Full Implementation)

> **Task Assignment:** W5 – Backend & Sessions: Hardening, Concurrency & Malformed-Request Tests, Log Hygiene, OpenAPI Examples & Runbook (Week 4: Days 22–30)  
> **Team:** SDE 8  
> **Project Directory:** `projects/sde-8-voicebot/`  
> **Target Git Branch:** `team/sde-8-voicebot` (or `jahnavi`)  
> **Repository:** `https://github.com/Yashuudevang/acd_voicebot` (Fork: `patelhemansi746-oss/voicebot` / `jahnavipatil11/VOICEBOT-AI-CO-POLIT`)  

---

## 📖 Overview

This release completes the final **Week 4 hardening milestone** (alongside all Weeks 1–3 deliverables) for the **Academia - AI Voice Co-Pilot** platform (Team SDE-8). It features:
- **7-State Session Lifecycle State Machine**: Formal state transitions across `created`, `active`, `paused`, `stopping`, `completed`, `failed`, and `expired`.
- **Strict Transition Enforcement**: Rejects illegal transitions on terminal states with typed 409 `ILLEGAL_TRANSITION` error envelopes.
- **Idempotent Commands**: Repeated `start`, `pause`, `resume`, and `stop` operations return the current session state safely without duplicate state side effects.
- **Readiness & Liveness Endpoints**: `GET /health` for liveness monitoring, and `GET /ready` (and `GET /health/ready`) for readiness checks.
- **Typed Error Envelope**: Adheres to the specification with `code`, `message_safe_for_user`, `retryable`, `correlation_id`, and `details_redacted`, with stack traces strictly excluded.
- **Request ID & Correlation ID Tracking**: Middleware sets and propagates `X-Request-ID` and `X-Correlation-Id` on all requests and responses.
- **Real-Time Event Streaming (SSE)**: Server-Sent Events endpoint (`GET /api/v1/sessions/:id/events`) streaming ordered lifecycle and context events with historical replay.
- **Reconnection without Gaps or Duplicates**: Reconnecting clients supplying `Last-Event-ID` or `?since=` receive strictly missed historical events followed by contiguous live SSE streams.
- **Concurrency & Event Isolation**: Proves that multiple parallel concurrent sessions never leak events or sequence counters across sessions.
- **Log Hygiene & Sensitive Payload Redaction**: Proves request logs, structured JSON, and error envelopes contain no audio buffers, transcripts, screen captures, or tokens.
- **OpenAPI 3.0.3 Specification**: Complete API contract (`docs/openapi.yaml`) with request and response examples for every single endpoint.
- **Operational Runbook**: Comprehensive operational runbook (`docs/RUNBOOK.md`) covering architecture, SOPs, and incident playbooks.
- **Clean-Clone Check**: Automated setup script (`npm run clean-check`) proving fresh clone configuration, server boot, and health/readiness.

---

## 🏗️ Architecture & Project Structure

```
projects/sde-8-voicebot/
├── docs/
│   ├── openapi.yaml                   # OpenAPI 3.0.3 specification with full request/response examples
│   └── RUNBOOK.md                     # Operational runbook with SOPs & incident response playbooks
├── .env.example                       # Template environment variables (safe mock defaults)
├── .env                               # Local configuration
├── .gitignore                         # Dependencies and build ignore rules
├── jest.config.js                     # Jest config enforcing >80% coverage threshold
├── package.json                       # Scripts, dependencies & engine configs
├── README.md                          # Complete documentation & API contracts
├── PULL_REQUEST.md                    # PR description, test evidence & acceptance table
├── tsconfig.json                      # Strict TypeScript configuration
├── src/
│   ├── app.ts                         # Express app pipeline with payload limits, request ID & error handling
│   ├── server.ts                      # Server entrypoint with graceful shutdown
│   ├── config/
│   │   ├── env.ts                     # Zod-validated startup config with safe mock defaults
│   │   └── launcher.config.ts         # Service orchestrator configuration
│   ├── controllers/
│   │   └── session.controller.ts      # HTTP handlers & Server-Sent Events streaming
│   ├── gateways/
│   │   ├── audio.gateway.ts           # Audio chunk ingestion and format validation
│   │   ├── transcription.gateway.ts   # Speech-to-text inference with mock prompts
│   │   ├── reasoning.gateway.ts       # Multimodal intent detection & Category C approval gating
│   │   └── workflow.gateway.ts        # Tool execution hub (calculator, file search)
│   ├── middleware/
│   │   ├── auth.middleware.ts         # Local loopback authorization boundary
│   │   ├── cors.middleware.ts         # CORS policy & headers
│   │   ├── error.middleware.ts        # Typed error envelope & AppError handling
│   │   ├── logger.middleware.ts       # Structured JSON logging & sensitive data redaction
│   │   ├── rate-limit.middleware.ts   # Sliding-window rate limiter (429)
│   │   ├── request-id.middleware.ts   # X-Request-ID & X-Correlation-Id generation/tracking
│   │   └── validate.middleware.ts     # Zod schema validation middleware
│   ├── routes/
│   │   ├── health.routes.ts           # GET /health & GET /ready monitoring endpoints
│   │   └── session.routes.ts          # REST endpoints, SSE stream & multimodal turn interact
│   ├── scripts/
│   │   ├── clean-check.ts             # Clean-clone setup & server verification check
│   │   ├── demo.ts                    # End-to-end multimodal demonstration script
│   │   └── launcher.ts                # Service orchestration tool with health check polling
│   ├── services/
│   │   ├── health.service.ts          # Aggregated gateway health service
│   │   ├── interaction.service.ts     # Orchestrator for multimodal interaction turns
│   │   └── session.service.ts         # 7-state lifecycle state machine, event store & inactivity expiry
│   └── types/
│       ├── common.types.ts            # Typed error envelope & API response definitions
│       └── session.types.ts           # Session lifecycle models, event definitions & Zod schemas
└── tests/
    ├── helpers/
    │   └── test-request.ts            # High-performance in-memory named pipe HTTP testing harness
    ├── unit/
    │   ├── app.test.ts                # App factory & middleware integration
    │   ├── audio.gateway.test.ts      # Audio gateway unit tests
    │   ├── auth.middleware.test.ts    # Local authorization boundary tests
    │   ├── cors.middleware.test.ts    # CORS origin filtering & rejection
    │   ├── env.config.test.ts         # Startup config validation & safe defaults
    │   ├── error.middleware.test.ts   # Typed error envelope & payload limits
    │   ├── health.routes.test.ts      # Health & readiness handlers
    │   ├── health.service.test.ts     # Gateway health aggregation tests
    │   ├── launcher.config.test.ts    # Launcher configuration verification
    │   ├── log-hygiene.test.ts        # Log hygiene and sensitive payload redaction tests
    │   ├── logger.middleware.test.ts  # Structured logging & sensitive redaction
    │   ├── rate-limit.middleware.test.ts # Rate limiting sliding window tests
    │   ├── reasoning.gateway.test.ts  # Multimodal intent and tool mapping tests
    │   ├── request-id.middleware.test.ts # Request ID & correlation ID middleware tests
    │   ├── session.controller.test.ts # Session controller methods & SSE stream
    │   ├── session.service.test.ts    # 7-state lifecycle machine, idempotency, expiry & events
    │   ├── transcription.gateway.test.ts # Transcription gateway tests
    │   ├── validate.middleware.test.ts# Zod input validation
    │   └── workflow.gateway.test.ts   # Workflow tool execution and safety gate tests
    ├── integration/
    │   ├── concurrency.test.ts        # Multi-session concurrency & event isolation tests
    │   ├── gateway.routes.test.ts     # Gateway route integration tests
    │   ├── health.routes.test.ts      # Route integration for /health, /ready, request IDs & errors
    │   ├── malformed-requests.test.ts # Malformed request typed error envelopes & zero stack traces
    │   ├── reconnect.test.ts          # Event replay with Last-Event-ID (zero gaps/duplicates)
    │   └── session.routes.test.ts     # Route integration for 7 states & SSE replay
    └── smoke/
        └── launcher.test.ts           # Launcher pre-flight & orchestrator smoke tests
```

---

## 🚦 Available Scripts

```bash
# Clean-clone verification check (build, test, boot server, assert health/ready, graceful shutdown)
npm run clean-check

# Run the full test suite with coverage thresholds (>80%)
npm test

# Run unit tests only
npm run test:unit

# Run integration tests only
npm run test:integration

# Start development server with hot reload
npm run dev

# Run end-to-end multimodal co-pilot demo
npm run demo

# Start service launcher with gateway health polling
npm run launcher

# Build production bundle
npm run build
```

---

## 🧪 Test Suite & Coverage Verification

All 26 test suites and 140 tests pass without failures:
```text
Test Suites: 26 passed, 26 total
Tests:       140 passed, 140 total
Statements:  97.30% (Threshold: 80%)
Branches:    86.50% (Threshold: 80%)
Functions:   98.64% (Threshold: 80%)
Lines:       97.50% (Threshold: 80%)
```
