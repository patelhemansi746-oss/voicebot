# AI Voice Co-Pilot — Agentic Workflow Engine

> **Agentic Workflow Architecture Deliverable (Weeks 1–4: Complete Release Hardening)**  
> Checkpoint & Resume, Failed-Step Recovery, Idempotency Keys, Step-Level Audit Trail with SHA-256 Hash Chaining, Progress Events, Reasoning Proposals, Backend Approval State, Failure-Injection Tests, Deterministic Replay Fixtures, Policy Matrix Enforcement, Workflow Runbook & Safe Tool Guide.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)](https://www.typescriptlang.org/)
[![Vitest](https://img.shields.io/badge/Tests-134%20passed-brightgreen.svg)](https://vitest.dev/)
[![Coverage](https://img.shields.io/badge/Coverage-90.38%25-success.svg)](https://github.com/)
[![Target Branch](https://img.shields.io/badge/Branch-team%2Fsde--8--voicebot-orange.svg)](https://github.com/)

---

## 📖 Overview

The **Agentic Workflow Engine** orchestrates multi-step contextual reasoning, validation, observable execution, and safe tool invocations for the Academia AI Voice Co-Pilot. Week 4 hardens the engine for the Day 30 release gate, proving that unsafe actions never execute through extensive failure injections, deterministic past-run replays, formal policy matrix enforcement, operational runbooks, and developer guides.

---

## 🚀 Key Capabilities Implemented across Milestones (Weeks 1–4):

### Week 4: Release Hardening & Policy Enforcement
1. **Failure-Injection Test Suite (`tests/failure-injection.test.ts`)**:
   - Injects direct dependency cycles ($A \to B \to A$) and self-loops ($A \to A$); verifies 0 tool executions.
   - Injects command injections (`; rm -rf /`, `&& rm -rf`) and XSS tags (`<script>`); verifies immediate blocking.
   - Injects out-of-scope parameters not in schema; verifies schema validation failure before tool handler dispatch.
   - Injects forbidden dangerous tools (`bash`, `exec`, `powershell`, `send_email`, `raw_socket`); unconditionally blocks them.
   - Injects duplicate runs & duplicate approvals; verifies idempotency locks guarantee exactly 1 execution.
   - Injects execution timeouts; verifies `TOOL_TIMEOUT` aborts cleanly.
   - Injects human approval rejections & expired TTLs; verifies sensitive actions execute **ZERO times**.

2. **Deterministic Replay Engine & Fixtures (`src/replay/`, `fixtures/replays/`)**:
   - Reproduces recorded past workflow executions deterministically without live side effects or non-deterministic variance.
   - Pre-recorded fixtures: `successful_academic_grading.json`, `rejected_sensitive_analysis.json`, and `transient_failure_recovery.json`.
   - Live recording roundtrip verification with 100% output matching.

3. **Formally Enforced Policy Matrix (`POLICY_MATRIX.md`, `src/policy/PolicyMatrix.ts`)**:
   - Formal lookup table defining `Tool × Risk Level × Approval Required × Scopes × Timeout × Retries`.
   - Every single row tested and enforced by `tests/policy-matrix.test.ts`.

4. **Workflow Runbook (`RUNBOOK.md`)**:
   - Runtime architecture, clean-clone setup, health checks, troubleshooting guide, error catalog, and recovery procedures.

5. **Developer Guide for Adding a Safe Tool (`ADDING_A_TOOL.md`)**:
   - End-to-end guide detailing security invariants, JSON schema parameter definitions, risk tier classification, policy matrix registration, mock executor handlers, and pre-merge checklist.

### Weeks 1–3 Foundations:
- **Checkpoint & Resume with Failed-Step Recovery (`CheckpointManager`)**: Completed steps are NEVER re-executed on recovery.
- **Idempotency Keys (`IdempotencyManager`)**: SHA-256 parameter hashing prevents duplicate tool execution.
- **Step-Level Cryptographic Audit Trail (`AuditTrail`)**: Immutable SHA-256 hash chaining with tamper verification (`verifyIntegrity()`).
- **Progress Events**: Monotonic 0%–100% progress events for real-time UI streaming.
- **Reasoning Proposal Integration (`ProposalManager`)**: Translates LLM proposals into validated execution contexts.
- **Deterministic 14-State FSM (`StateMachine`, `TransitionTable`)**: Manages lifecycle from `IDLE` through `COMPLETED` / `FAILED`.

---

## ⚡ Quick Start

### 1. Installation
```bash
npm install
```

### 2. Run Tests & Coverage
```bash
# Run all 14 test suites (134 tests passing 100%)
npm test

# Run test coverage check (>90% achieved across all modules)
npm run test:coverage

# Build TypeScript to dist/
npm run build
```

### 3. Run Demonstrations
```bash
# 1. Week 4 Release Hardening Demo: Failure Injections, Replays & Policy Matrix
npm run demo:week4

# 2. Week 3 Demo: Checkpoint & Resume, Idempotency, Audit Trail & Backend Approvals
npm run demo:week3

# 3. Week 2 Policy Demo: Validation, Approved vs Rejected Plan, Safe Executor
npm run demo:week2

# 4. Week 1 State Machine & Saga Rollback Demo
npm run demo

# 5. Interactive Web Visualizer Dashboard (HTTP + SSE)
npm run demo:ui
```

---

## 📁 Repository Structure

```text
├── fixtures/replays/           # Deterministic Replay Fixtures (JSON)
│   ├── successful_academic_grading.json
│   ├── rejected_sensitive_analysis.json
│   └── transient_failure_recovery.json
├── src/
│   ├── audit/                  # Step-level Audit Trail with SHA-256 Hash Chaining
│   ├── checkpoint/             # Checkpoint Persistence & Resume Engine
│   ├── policy/                 # Policy Matrix Enforcement & Validation
│   │   ├── PolicyMatrix.ts
│   │   └── index.ts
│   ├── reasoning/              # Reasoning Proposal Ingestion & Evaluation
│   ├── recovery/               # Error Recovery & Saga Rollback Compensations
│   ├── replay/                 # Deterministic Replay Engine
│   │   ├── ReplayEngine.ts
│   │   └── index.ts
│   ├── safety/                 # Approval Gate, Idempotency & Permission Policies
│   ├── scheduler/              # SafeExecutor & WorkflowOrchestrator
│   ├── state-machine/          # Deterministic 14-State FSM
│   ├── tools/                  # Allow-listed Harmless Mock Tool Registry
│   ├── types/                  # Single-contract Schemas (ToolSpec, Policy, Replay, etc.)
│   ├── validation/             # PlanValidator (3-Color DFS Cycle Detection)
│   └── demo/                   # CLI, Web Visualizer & Live Demonstration Scripts
├── tests/                      # 14 Test Suites (134 Tests, 100% Passing)
│   ├── failure-injection.test.ts # Week 4 Failure Injections
│   ├── replay.test.ts          # Week 4 Deterministic Replays
│   ├── policy-matrix.test.ts   # Week 4 Policy Matrix Enforcement
│   ├── audit-progress.test.ts
│   ├── checkpoint-resume.test.ts
│   ├── reasoning-approvals.test.ts
│   └── ...
├── POLICY_MATRIX.md            # Formal Policy Matrix Specification
├── RUNBOOK.md                  # Workflow Engine Operations Runbook
├── ADDING_A_TOOL.md            # Developer Guide for Adding Safe Tools
└── projects/sde-8-voicebot/    # Monorepo Mirror for Course Grading Path
```

---

## 🔒 Security & Policy Invariants

- **Harmless Tools Only**: Default mock mode. Real shell/OS execution strictly disabled.
- **No Unrestricted Computer Control**: `exec`, `bash`, `shell`, `terminal`, `powershell`, `mouse`, `keyboard` forbidden.
- **No External Sending**: `send_email`, `smtp`, `http_post_external` forbidden.
- **Zero Secrets / PII**: No `.env`, API keys, recordings, or user identifiers in repository history.
- **Never Push Directly to Main**: Work committed on feature branch off `team/sde-8-voicebot` and submitted via PR targeting `team/sde-8-voicebot`.
