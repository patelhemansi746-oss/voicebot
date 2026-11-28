/**
 * Policy Matrix Schemas & Types
 * Defines the formal Tool × Risk Level × Approval Required policy table.
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import { RiskLevel } from './safety.js';

export interface PolicyMatrixEntry {
  toolName: string;
  riskLevel: RiskLevel;
  approvalRequired: boolean;
  requiredScopes: string[];
  isIdempotent: boolean;
  maxExecutionTimeoutMs: number;
  maxRetryAttempts: number;
  description: string;
  allowedParameters: string[];
  deniedParameters?: string[];
}

export interface PolicyEvaluationRequest {
  toolName: string;
  riskLevel: RiskLevel;
  parameters: Record<string, unknown>;
  callerScopes?: string[];
}

export interface PolicyEvaluationResult {
  allowed: boolean;
  approvalRequired: boolean;
  entry?: PolicyMatrixEntry;
  violationReason?: string;
  code?: 'DISALLOWED_TOOL' | 'INSUFFICIENT_SCOPES' | 'MALICIOUS_PARAMETERS' | 'RISK_LEVEL_EXCEEDED';
}
