/**
 * Formal Policy Matrix Engine
 * Maintains the normative Tool × Risk Level × Approval Required lookup table.
 * Enforces policy invariants and validates incoming tool executions against security constraints.
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import { RiskLevel } from '../types/safety.js';
import {
  PolicyMatrixEntry,
  PolicyEvaluationRequest,
  PolicyEvaluationResult,
} from '../types/policy.js';

export class PolicyMatrix {
  private static readonly POLICY_TABLE: PolicyMatrixEntry[] = [
    // -------------------------------------------------------------------------
    // CALCULATOR MATRIX ROWS
    // -------------------------------------------------------------------------
    {
      toolName: 'calculator',
      riskLevel: RiskLevel.A_INFORMATIONAL,
      approvalRequired: false,
      requiredScopes: ['math:calculate', 'tools:read'],
      isIdempotent: true,
      maxExecutionTimeoutMs: 5000,
      maxRetryAttempts: 3,
      description: 'Standard arithmetic calculations (read-only, side-effect free)',
      allowedParameters: ['expression'],
    },
    {
      toolName: 'calculator',
      riskLevel: RiskLevel.B_LOW_RISK,
      approvalRequired: false,
      requiredScopes: ['math:calculate'],
      isIdempotent: true,
      maxExecutionTimeoutMs: 5000,
      maxRetryAttempts: 3,
      description: 'Statistical or multi-term mathematical calculations',
      allowedParameters: ['expression', 'precision'],
    },
    {
      toolName: 'calculator',
      riskLevel: RiskLevel.C_SENSITIVE,
      approvalRequired: true,
      requiredScopes: ['math:calculate', 'academic:grades:write'],
      isIdempotent: true,
      maxExecutionTimeoutMs: 10000,
      maxRetryAttempts: 0, // High-stakes computations require explicit approval and zero retries on error
      description: 'High-stakes grade scaling, exam weighting, or financial formulas',
      allowedParameters: ['expression', 'curveFactor', 'auditCategory'],
    },

    // -------------------------------------------------------------------------
    // SUMMARIZE_TEXT MATRIX ROWS
    // -------------------------------------------------------------------------
    {
      toolName: 'summarize_text',
      riskLevel: RiskLevel.A_INFORMATIONAL,
      approvalRequired: false,
      requiredScopes: ['text:summarize', 'tools:read'],
      isIdempotent: true,
      maxExecutionTimeoutMs: 8000,
      maxRetryAttempts: 2,
      description: 'Summarizing public syllabus, announcements, or documentation',
      allowedParameters: ['text', 'maxTokens'],
    },
    {
      toolName: 'summarize_text',
      riskLevel: RiskLevel.B_LOW_RISK,
      approvalRequired: false,
      requiredScopes: ['text:summarize'],
      isIdempotent: true,
      maxExecutionTimeoutMs: 8000,
      maxRetryAttempts: 2,
      description: 'Summarizing lecture notes, study materials, or query answers',
      allowedParameters: ['text', 'maxTokens', 'format'],
    },
    {
      toolName: 'summarize_text',
      riskLevel: RiskLevel.C_SENSITIVE,
      approvalRequired: true,
      requiredScopes: ['text:summarize', 'academic:records:read'],
      isIdempotent: true,
      maxExecutionTimeoutMs: 15000,
      maxRetryAttempts: 0,
      description: 'Summarizing confidential student transcripts or faculty peer evaluations',
      allowedParameters: ['text', 'maxTokens', 'redactPii'],
    },
  ];

  /**
   * Forbidden tools that violate the safety invariant: unrestricted computer control / external sending
   */
  private static readonly FORBIDDEN_TOOLS = new Set([
    'exec',
    'bash',
    'shell',
    'terminal',
    'powershell',
    'sh',
    'cmd',
    'mouse',
    'keyboard',
    'send_email',
    'smtp',
    'send_external',
    'http_post_external',
    'raw_socket',
  ]);

  /**
   * Retrieve the complete policy matrix table
   */
  public getMatrix(): PolicyMatrixEntry[] {
    return [...PolicyMatrix.POLICY_TABLE];
  }

  /**
   * Find entry for a tool and risk level
   */
  public getEntry(toolName: string, riskLevel: RiskLevel): PolicyMatrixEntry | undefined {
    return PolicyMatrix.POLICY_TABLE.find(
      (e) => e.toolName === toolName && e.riskLevel === riskLevel
    );
  }

  /**
   * Evaluate a proposed tool execution against the policy matrix
   */
  public evaluate(request: PolicyEvaluationRequest): PolicyEvaluationResult {
    // 1. Check for dangerous forbidden tools
    if (PolicyMatrix.FORBIDDEN_TOOLS.has(request.toolName.toLowerCase())) {
      return {
        allowed: false,
        approvalRequired: false,
        code: 'DISALLOWED_TOOL',
        violationReason: `Tool '${request.toolName}' is strictly forbidden by policy: violates safety invariant (no unrestricted computer control or external sending).`,
      };
    }

    // 2. Lookup policy row
    const entry = this.getEntry(request.toolName, request.riskLevel);
    if (!entry) {
      return {
        allowed: false,
        approvalRequired: false,
        code: 'DISALLOWED_TOOL',
        violationReason: `No policy matrix entry matches tool '${request.toolName}' at risk level '${request.riskLevel}'. Execution forbidden by default-deny policy.`,
      };
    }

    // 3. Validate parameter schema / keys
    const paramKeys = Object.keys(request.parameters);
    for (const key of paramKeys) {
      if (!entry.allowedParameters.includes(key)) {
        return {
          allowed: false,
          approvalRequired: false,
          entry,
          code: 'MALICIOUS_PARAMETERS',
          violationReason: `Parameter '${key}' is not allowed for tool '${request.toolName}' at risk level '${request.riskLevel}'. Allowed keys: [${entry.allowedParameters.join(', ')}].`,
        };
      }

      // Check for command injection or script injection signatures
      const val = String(request.parameters[key]);
      if (
        val.includes('<script>') ||
        val.includes('javascript:') ||
        val.includes('; rm -rf') ||
        val.includes('&& rm -rf') ||
        val.includes('| bash')
      ) {
        return {
          allowed: false,
          approvalRequired: false,
          entry,
          code: 'MALICIOUS_PARAMETERS',
          violationReason: `Malicious injection payload detected in parameter '${key}'. Execution rejected.`,
        };
      }
    }

    // 4. Validate permission scopes if caller provided scopes
    if (request.callerScopes !== undefined) {
      const hasWildcard = request.callerScopes.includes('*');
      if (!hasWildcard) {
        const missing = entry.requiredScopes.filter((reqScope) => {
          if (request.callerScopes!.includes(reqScope)) return false;
          // Check prefix wildcard, e.g. 'tools:*' matches 'tools:read'
          const prefix = reqScope.split(':')[0] + ':*';
          return !request.callerScopes!.includes(prefix);
        });

        if (missing.length > 0) {
          return {
            allowed: false,
            approvalRequired: false,
            entry,
            code: 'INSUFFICIENT_SCOPES',
            violationReason: `Caller lacks required permission scopes for tool '${request.toolName}': missing [${missing.join(', ')}].`,
          };
        }
      }
    }

    return {
      allowed: true,
      approvalRequired: entry.approvalRequired,
      entry,
    };
  }
}
