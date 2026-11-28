# Workflow Engine Operations Runbook

## 1. System Overview

The **Academia AI Voice Co-Pilot Agentic Workflow Engine** is a deterministic, observable, recoverable execution runtime. It orchestrates voice commands and multi-step academic tasks into formal directed acyclic execution graphs with strict safety gates, human-in-the-loop approvals, step-level audit trails, and checkpoint recovery.

```
[Voice / Text Request]
         ↓
 [Reasoning Engine] ──(Proposes Plan)──→ [Plan Validator] (Cycles / Schema Check)
                                                ↓
                                      [Workflow Orchestrator]
                                                ↓
       ┌─────────────────────────────── State Machine ───────────────────────────────┐
       │ IDLE → OBSERVING → REASONING → PLANNING → AWAITING_APPROVAL → EXECUTING_TOOL│
       │                                                    ↑                ↓       │
       │                                             (User Decision)    VERIFYING    │
       │                                                                     ↓       │
       │                                                         RESPONDING → COMPLETED│
       └─────────────────────────────────────────────────────────────────────────────┘
                                                ↓
                   [Audit Trail] (SHA-256 Merkle Chain) + [Checkpoint Manager]
```

---

## 2. Clean-Clone Setup & Quick Start

### Prerequisites
- Node.js `v20.x` or `v22.x` (LTS recommended)
- npm `v10.x`+
- Operating System: Windows, Linux, or macOS

### Step-by-Step Installation
```bash
# 1. Clone repository
git clone https://github.com/Yashuudevang/acd_voicebot.git
cd acd_voicebot

# 2. Check out working branch
git checkout feat-week-4-release-hardening

# 3. Install dependencies
npm install

# 4. Verify compiler health
npm run build

# 5. Run full test suite
npm test

# 6. Verify test coverage (>80% required)
npm run test:coverage
```

### Running Demonstrations
```bash
# Week 4 Release Hardening Demo (Failure Injections, Replays & Policy Matrix)
npm run demo:week4

# Week 3 Checkpoint & Resume Demo
npm run demo:week3

# Week 2 State Machine & Approval Gate Demo
npm run demo:week2

# Interactive Web UI Demo (Terminal + Browser)
npm run demo:web
```

---

## 3. Operational Health Checks & Observability

### 3.1 Audit Trail Verification
Every workflow execution records immutable events with cryptographic link verification:
```typescript
import { AuditTrail } from './src/audit/AuditTrail.js';

const auditTrail = new AuditTrail();
// Run integrity verification across recorded blocks:
const integrity = auditTrail.verifyIntegrity();
if (!integrity.valid) {
  console.error(`Audit log tampered at record: ${integrity.corruptedRecordId}`);
}
```

### 3.2 SSE Progress Stream
Clients subscribe to real-time execution telemetry via Server-Sent Events (`GET /api/progress/stream`):
- `percentage`: Progress 0% to 100%
- `currentStep`: Currently executing step ID and name
- `status`: `running` | `completed` | `paused` | `failed` | `resumed`
- `details`: Human-readable status description

---

## 4. Failure Scenarios & Troubleshooting Procedures

### 4.1 Cyclic Dependency Detected (`DEPENDENCY_CYCLE_DETECTED`)
- **Symptom**: Workflow fails before starting; error code `PLAN_VALIDATION_ERROR`.
- **Root Cause**: Proposed workflow contains circular dependencies (e.g., Step A depends on Step B, and Step B depends on Step A) or self-loops (Step A depends on Step A).
- **Resolution**:
  1. Inspect the validation error details for `cycle: [step_A, step_B, step_A]`.
  2. Restructure transitions or step dependencies using `WorkflowBuilder.addSequentialTransitions()` to guarantee a Directed Acyclic Graph (DAG).
  3. No tools are executed when a cycle is detected.

### 4.2 Malicious Parameter Injection (`MALICIOUS_PARAMETERS`)
- **Symptom**: Step rejected before tool dispatch; error `MALICIOUS_PARAMETERS`.
- **Root Cause**: Input parameters contain shell metacharacters (`; rm -rf`, `&&`, `|`) or XSS tags (`<script>`).
- **Resolution**:
  1. Inspect `policyEvaluationResult.violationReason`.
  2. Sanitize user voice inputs before populating workflow variables.
  3. Confirm tool arguments adhere strictly to the allowed JSON schema.

### 4.3 Step Timeout (`TOOL_TIMEOUT`)
- **Symptom**: Step execution exceeds timeout limit (e.g. 5000ms or step-configured `timeoutMs`).
- **Root Cause**: Downstream tool hung or external API response delayed.
- **Resolution**:
  1. If operation is idempotent (`isIdempotent: true`), retry will trigger according to configured `RetryPolicy`.
  2. If non-idempotent, orchestrator halts to protect against duplicate partial side effects.
  3. Tune `timeoutMs` in the workflow step definition if processing large datasets.

### 4.4 Rejected Human Approval (`APPROVAL_REJECTED`)
- **Symptom**: Workflow stops at `AWAITING_APPROVAL` with `ACTION_APPROVAL_BLOCKED`.
- **Root Cause**: The faculty user clicked "Reject" or denied voice confirmation.
- **Resolution**:
  1. This is normal, intended safety behavior.
  2. If fallback action is defined (`DEFAULT_OUTPUT` or `ALTERNATIVE_STEP`), the recovery engine will execute the alternate safe path.
  3. Otherwise, the workflow transitions to `FAILED` with zero tool executions.

### 4.5 Expired Approval Token (`APPROVAL_EXPIRED`)
- **Symptom**: Approval submitted after TTL window (default 300,000 ms / 5 min).
- **Root Cause**: User did not respond before timeout.
- **Resolution**:
  1. The approval token is invalidated.
  2. Submit a new workflow request to generate a fresh approval token.

### 4.6 Resuming From Checkpoints
To resume an interrupted or failed workflow without re-running finished steps:
```typescript
import { WorkflowOrchestrator } from './src/scheduler/WorkflowOrchestrator.js';

// Resume from the last failure checkpoint:
const result = await orchestrator.resumeWorkflow('ckpt_wf_101_failure', {
  validatePlan: true,
});
console.log('Resumed result:', result.finalState); // COMPLETED
```
**CRITICAL GUARANTEE**: Checkpoint resumption skips all previously completed steps; idempotency keys prevent duplicate runs.

---

## 5. Error Code Catalog

| Error Code | Layer | Meaning | Recovery Action |
|---|---|---|---|
| `PLAN_VALIDATION_ERROR` | Validation | Workflow plan violates DAG, schema, or tool allowlist | Fix workflow plan definition; check cycles |
| `DEPENDENCY_CYCLE_DETECTED` | Validation | Circular dependency found in workflow steps | Break circular reference |
| `DANGEROUS_TOOL_FORBIDDEN` | Policy / Safety | Requested tool is in forbidden keyword list | Use harmless mock tool or sandboxed alternative |
| `MALICIOUS_PARAMETERS` | Policy | Input contains shell/script injection string | Sanitize input parameters |
| `PARAM_VALIDATION_ERROR` | Tool Registry | Parameter type mismatch or missing required key | Check parameter object against tool schema |
| `TOOL_TIMEOUT` | Safe Executor | Tool execution exceeded allocated millisecond limit | Increase `timeoutMs` or check tool responsiveness |
| `ACTION_APPROVAL_BLOCKED` | Safety Gate | Sensitive tool attempted execution without approval | Submit approval decision via UI / API |
| `APPROVAL_EXPIRED` | Safety Gate | Approval request TTL elapsed before user confirmation | Re-trigger workflow |
| `IDEMPOTENCY_VIOLATION` | Safety Gate | Duplicate execution attempted with same idempotency key | Reuse cached execution result |
| `WORKFLOW_CANCELLED` | Orchestrator | Workflow execution aborted via AbortController | Re-initiate workflow if user requests |

---

## 6. Contact & Escalation

- **Team**: SDE-8 Agentic Workflow Team
- **Repository**: `https://github.com/Yashuudevang/acd_voicebot`
- **Release Gate**: Day 30 Production Hardening (Clean Clone, Full Demo, >80% Coverage)
