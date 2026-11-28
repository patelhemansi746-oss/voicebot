/**
 * Deterministic Replay Schemas & Types
 * Defines replay fixtures, execution snapshots, and replay verification contracts.
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import { WorkflowPlan, WorkflowState, WorkflowResult } from './workflow.js';
import { AuditRecord } from './audit.js';

export interface RecordedStepExecution {
  stepId: string;
  stepName: string;
  toolName?: string;
  parameters?: Record<string, unknown>;
  output?: unknown;
  error?: { message: string; code?: string };
  durationMs: number;
  approvalToken?: string;
  approvalGranted?: boolean;
}

export interface ReplayFixture {
  fixtureVersion: string;
  fixtureId: string;
  recordedAt: number;
  environment: {
    nodeVersion: string;
    engineVersion: string;
    mockMode: boolean;
  };
  workflowPlan: WorkflowPlan;
  initialContext: {
    workflowId: string;
    intent: string;
    variables: Record<string, unknown>;
    rawVoiceInput?: string;
  };
  expectedResult: {
    finalState: WorkflowState;
    success: boolean;
    executedSteps: string[];
    outputs: Record<string, unknown>;
  };
  recordedSteps: RecordedStepExecution[];
  auditRecordsSnapshot: AuditRecord[];
}

export interface ReplayVerificationResult {
  matchesRecorded: boolean;
  fixtureId: string;
  actualFinalState: WorkflowState;
  expectedFinalState: WorkflowState;
  stepMatchDetails: Array<{
    stepId: string;
    matched: boolean;
    actualOutput?: unknown;
    expectedOutput?: unknown;
  }>;
  differences?: string[];
  actualResult: WorkflowResult;
}
