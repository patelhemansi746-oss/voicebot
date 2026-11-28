# Policy Matrix: Safety Gates & Tool Execution Rules

## 1. Overview & Threat Model

The **Academia AI Voice Co-Pilot** enforces defense-in-depth safety governance across all tool invocations. The agentic workflow engine mediates between natural language reasoning proposals, human-in-the-loop decisions, and backend execution environments.

### Security Invariants
1. **Forbidden Tools Invariant**: Tools capable of arbitrary command execution, interactive shell control, low-level socket manipulation, or unauthorized outbound communication (`bash`, `shell`, `exec`, `powershell`, `terminal`, `send_email`, `smtp`, `raw_socket`) are **unconditionally rejected** with `DANGEROUS_TOOL_FORBIDDEN`.
2. **Approval Gate Invariant**: Any action classified as **Category C (Sensitive)** or **Category D (High-Risk/Destructive)** requires explicit user approval. Actions with rejected or expired approvals **NEVER** execute under any circumstance.
3. **Idempotency & Retries Invariant**: Automatic retries are **strictly restricted** to operations explicitly declared as idempotent (`isIdempotent: true`). Non-idempotent operations are never retried automatically to prevent duplicate side effects.
4. **Schema & Argument Sanitization**: All runtime arguments are checked against strict JSON schemas (`additionalProperties: false`). Payloads containing command injection delimiters (`;`, `&&`, `|`) or cross-site scripting tags (`<script>`) are rejected prior to execution.

---

## 2. Policy Matrix Table

The following matrix formally defines the policy governing every supported tool across risk levels, required approvals, permission scopes, timeouts, and retry policies:

| Row ID | Tool Name | Risk Level | Human Approval Required | Required Scopes | Default Timeout | Max Retries | Failure Behavior | Description |
|---|---|---|---|---|---|---|---|---|
| **PM-01** | `calculator` | `A_INFORMATIONAL` | **No** (Auto-Allowed) | `math:calculate`, `tools:read` | 5,000 ms | 3 (Exp. Backoff) | `RETRY` | Safe evaluation of arithmetic expressions and numeric formulas. |
| **PM-02** | `calculator` | `B_LOW_RISK` | **No** (Policy-Controlled) | `math:calculate`, `tools:read` | 5,000 ms | 2 | `RETRY` | Batch calculation or table evaluations. |
| **PM-03** | `calculator` | `C_SENSITIVE` | **Yes** (Explicit Prompt) | `math:calculate`, `tools:read`, `audit:write` | 10,000 ms | 0 (No Retries) | `FAIL` | Grade calculation directly impacting student transcript records. |
| **PM-04** | `summarize_text` | `A_INFORMATIONAL` | **No** (Auto-Allowed) | `text:summarize`, `tools:read` | 10,000 ms | 2 | `RETRY` | Summarization of public syllabi, lecture notes, and non-confidential texts. |
| **PM-05** | `summarize_text` | `B_LOW_RISK` | **No** (Policy-Controlled) | `text:summarize`, `tools:read` | 10,000 ms | 2 | `RETRY` | Aggregating multiple class notes into a study guide. |
| **PM-06** | `summarize_text` | `C_SENSITIVE` | **Yes** (Explicit Prompt) | `text:summarize`, `tools:read`, `confidential:read` | 15,000 ms | 0 (No Retries) | `FAIL` | Summarizing confidential faculty evaluations, peer reviews, or disciplinary notes. |
| **PM-07** | `file_read` | `A_INFORMATIONAL` | **No** (Auto-Allowed) | `files:read` | 5,000 ms | 2 | `RETRY` | Reading authorized workspace files within sandbox boundaries. |
| **PM-08** | `file_write` | `C_SENSITIVE` | **Yes** (Explicit Prompt) | `files:write`, `workspace:modify` | 10,000 ms | 0 (No Retries) | `FAIL` | Creating or modifying project files. Requires user confirmation. |
| **PM-09** | `file_delete` | `D_HIGH_RISK_DESTRUCTIVE` | **Yes** (Double Confirmation) | `files:delete`, `admin:destructive` | 5,000 ms | 0 (Strictly Blocked) | `FAIL` | Deleting files. Double confirmation strictly mandatory; auto-approval impossible. |
| **PM-10** | `bash` / `exec` / `powershell` | `*` | **FORBIDDEN** | None (N/A) | N/A | 0 | `ABORT` | **Strictly prohibited**. Cannot be registered or executed under any policy. |
| **PM-11** | `send_email` / `smtp` | `*` | **FORBIDDEN** | None (N/A) | N/A | 0 | `ABORT` | **Strictly prohibited**. External communication gated out of mock sandbox. |

---

## 3. Risk Level Classifications

Based on PRD Section 18, actions are categorized into four distinct tiers:

### Category A — Informational
- **Characteristics**: Read-only, zero side effects, completely reversible.
- **Examples**: Calculating numbers (`calculator`), summarizing visible lecture text (`summarize_text`), retrieving syllabus info.
- **Approval Policy**: Auto-approved. No user interruption.

### Category B — Low-Risk Interaction
- **Characteristics**: Local non-destructive operations, cached lookups, read operations.
- **Examples**: Workspace directory listing, reading public student handouts.
- **Approval Policy**: Configurable auto-approval policy (enabled by default for interactive efficiency).

### Category C — Sensitive Action
- **Characteristics**: Modifications to workspace state, generation of student-facing communications, viewing confidential materials.
- **Examples**: Overwriting grading spreadsheets, summarizing confidential peer reviews, generating formal report cards.
- **Approval Policy**: **Explicit human approval required**. Orchestrator transitions to `AWAITING_APPROVAL` and pauses execution until approved or rejected.

### Category D — High-Risk / Destructive
- **Characteristics**: Permanent state destruction, irreversible modifications, administrative resets.
- **Examples**: Bulk file deletion, workspace reset, clearing audit histories.
- **Approval Policy**: **Double confirmation strictly required**. Auto-approval is structurally disallowed in code (`autoApproveLevelD: false` invariant).

---

## 4. Parameter Constraints & Injection Defense

The policy matrix enforces runtime parameter validation before any tool executor receives control:

### Malicious Payload Filtering
Any string parameter matching the following injection patterns is rejected with `MALICIOUS_PARAMETERS`:
- **Shell Command Injections**: `;\s*rm\s+-rf`, `&&\s*rm\s+-rf`, `\|\s*rm\s+-rf`, `;\s*cat\s+/etc`, `&&\s*del`, `;\s*format\s+`
- **Cross-Site Scripting (XSS)**: `<\s*script[^>]*>`, `javascript:`, `onerror\s*=`, `onload\s*=`

### Scope & Role Enforcement
- Calls require permission scopes defined in `requiredScopes`.
- Global wildcard `*` satisfies all requirements.
- Prefix wildcards (e.g., `math:*`, `files:*`) satisfy child scopes.
- Missing scopes trigger `PERMISSION_SCOPE_DENIED` and immediate step failure.

---

## 5. Verification & Test Evidence

Every row of this policy matrix is tested and enforced by `tests/policy-matrix.test.ts`:
- Rows PM-01 to PM-06: Verified for allowed status, timeout constraints, and risk tiers.
- PM-10 & PM-11: Verified with `INVARIANT: Forbidden dangerous tools are unconditionally blocked`.
- Parameter constraints: Verified with `INVARIANT: Malicious shell injection is blocked` and `INVARIANT: Cross-site script injection is blocked`.
