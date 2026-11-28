# Developer Guide: Adding a Safe Tool

This guide explains how to safely define, register, policy-guard, test, and expose a new tool in the **Academia AI Voice Co-Pilot** workflow engine.

---

## 1. Safety Architecture & Principles

Before adding any new capability, understand the non-negotiable safety principles:

1. **Harmless Mock Mode**: In this repository, tools operate exclusively in mock simulation mode. Real operating-system process spawning, remote shell access, or unbounded network sockets are strictly forbidden.
2. **Forbidden Names & Capabilities**: Any tool name containing keywords such as `exec`, `shell`, `bash`, `powershell`, `terminal`, `send_email`, `smtp`, or `raw_socket` is unconditionally rejected at registration and execution time by `ToolRegistry` and `PolicyMatrix`.
3. **Single Contract Definition**: Schemas, interfaces, and types are defined **once** in `src/types/` and imported everywhere else.
4. **Defense in Depth**: Every tool call is gated by:
   - Tool Allowlist Check
   - JSON Schema Parameter Validation (`additionalProperties: false`)
   - Permission Scope Check (`grantedScopes`)
   - Human-in-the-Loop Safety Gate (Categories C and D)
   - Hard Timeout Guard (`timeoutMs`)
   - Bounded Retry Guard (idempotent tools only)

---

## 2. Step-by-Step Implementation Guide

### Step 1: Define the Tool Specification (`ToolSpec`)

Open `src/tools/built-in-tools.ts` (or your tool definition file) and create your `ToolSpec`:

```typescript
import { ToolSpec } from '../types/tool.js';
import { RiskLevel } from '../types/safety.js';

export const MY_NEW_TOOL: ToolSpec = {
  name: 'format_citation',
  description: 'Formats academic citations into APA, MLA, or IEEE format',
  purpose: 'Academic bibliography generation and reference styling',
  riskLevel: RiskLevel.A_INFORMATIONAL, // or B_LOW_RISK, C_SENSITIVE, D_HIGH_RISK_DESTRUCTIVE
  requiredScopes: ['academic:read', 'tools:format'],
  isIdempotent: true, // true if safe to retry without side effects
  parameters: {
    type: 'object',
    properties: {
      rawReference: {
        type: 'string',
        description: 'Raw reference or author text to format',
        required: true,
      },
      style: {
        type: 'string',
        description: 'Target citation format',
        enum: ['APA', 'MLA', 'IEEE', 'Chicago'],
      },
    },
    required: ['rawReference'],
    additionalProperties: false, // Disallow unexpected/injected parameters
  },
  failureBehavior: 'RETRY', // 'RETRY' or 'ABORT'
  timeoutMs: 5000,
};
```

---

### Step 2: Assign the Correct Risk Level

Refer to PRD Section 18 to classify your tool:

| Risk Level | When to Use | Approval Required? | Retry Permitted? |
|---|---|---|---|
| `A_INFORMATIONAL` | Read-only queries, calculations, formatting, public summaries | No | Yes (if idempotent) |
| `B_LOW_RISK` | Directory listing, reading local non-confidential notes | No (configurable) | Yes (if idempotent) |
| `C_SENSITIVE` | Modifying student grades, writing files, accessing confidential data | **Yes** (Explicit confirmation) | No |
| `D_HIGH_RISK_DESTRUCTIVE` | Permanent file deletion, database resets | **Yes** (Double confirmation) | Strictly No |

---

### Step 3: Register in the Policy Matrix

Update `src/policy/PolicyMatrix.ts` to include your tool's baseline policies:

```typescript
// In src/policy/PolicyMatrix.ts:
{
  toolName: 'format_citation',
  riskLevel: RiskLevel.A_INFORMATIONAL,
  requiresApproval: false,
  allowedParameters: ['rawReference', 'style'],
  defaultTimeoutMs: 5000,
  maxRetries: 3,
  requiredScopes: ['academic:read', 'tools:format'],
  description: 'Format academic bibliography entries',
}
```

---

### Step 4: Implement Mock Executor Handler

Add the simulation handler to `src/tools/MockToolExecutor.ts` inside `setupDefaultMockHandlers()`:

```typescript
// In src/tools/MockToolExecutor.ts:
this.mockBehaviors.set('format_citation', {
  mockHandler: (params) => {
    const raw = String(params.rawReference || '');
    const style = String(params.style || 'APA');
    return {
      formatted: `[${style}] ${raw}. (2026). Academia Press.`,
      citationCount: 1,
    };
  },
});
```

---

### Step 5: Write Comprehensive Tests

Create tests in `tests/` covering both success and safety boundary cases:

```typescript
import { describe, it, expect } from 'vitest';
import { ToolRegistry } from '../src/tools/ToolRegistry.js';
import { MockToolExecutor } from '../src/tools/MockToolExecutor.js';
import { RiskLevel } from '../src/types/safety.js';

describe('format_citation Tool', () => {
  it('executes valid citation formatting', async () => {
    const executor = new MockToolExecutor();
    const result = await executor.execute({
      requestId: 'req_1',
      toolName: 'format_citation',
      parameters: { rawReference: 'Knuth, D. The Art of Computer Programming', style: 'APA' },
      riskLevel: RiskLevel.A_INFORMATIONAL,
    });

    expect(result.success).toBe(true);
    expect(result.data).toHaveProperty('formatted');
  });

  it('rejects out-of-scope parameters', async () => {
    const executor = new MockToolExecutor();
    const result = await executor.execute({
      requestId: 'req_2',
      toolName: 'format_citation',
      parameters: {
        rawReference: 'Test',
        maliciousParam: 'true',
      },
      riskLevel: RiskLevel.A_INFORMATIONAL,
    });

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe('PARAM_VALIDATION_ERROR');
  });
});
```

---

## 3. Pre-Merge Verification Checklist

Before opening a pull request, ensure every item on this checklist is satisfied:

- [ ] Tool name contains zero forbidden keywords (`exec`, `bash`, `shell`, `send_email`, etc.).
- [ ] Schema is strictly typed with `additionalProperties: false`.
- [ ] Risk level is accurately assigned (A, B, C, or D).
- [ ] Policy matrix row is registered and covered by `tests/policy-matrix.test.ts`.
- [ ] Tool handler handles timeouts cleanly without unhandled promise rejections.
- [ ] Non-idempotent tools have `maxRetries: 0` and `isIdempotent: false`.
- [ ] All unit and failure-injection tests pass (`npm test`).
- [ ] Code coverage remains >= 80% (`npm run test:coverage`).
- [ ] No secrets, `.env` files, or PII are committed.
