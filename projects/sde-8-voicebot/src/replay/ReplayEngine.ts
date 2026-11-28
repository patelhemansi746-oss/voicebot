/**
 * Deterministic Replay Engine
 * Records, serializes, and deterministically replays workflow executions.
 * Validates regression-free execution against recorded fixtures without live side-effects.
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  ReplayFixture,
  ReplayVerificationResult,
  RecordedStepExecution,
} from '../types/replay.js';
import {
  WorkflowPlan,
  WorkflowContext,
  WorkflowResult,
} from '../types/workflow.js';
import { AuditRecord } from '../types/audit.js';
import { WorkflowOrchestrator } from '../scheduler/WorkflowOrchestrator.js';
import { MockToolExecutor } from '../tools/MockToolExecutor.js';
import { SafetyGate } from '../safety/SafetyGate.js';

export class ReplayEngine {
  /**
   * Record a completed workflow run into a deterministic fixture
   */
  public recordRun(
    plan: WorkflowPlan,
    context: WorkflowContext,
    result: WorkflowResult,
    recordedSteps: RecordedStepExecution[],
    auditRecords: AuditRecord[] = []
  ): ReplayFixture {
    const fixtureId = `fix_${plan.id}_${Date.now()}`;

    return {
      fixtureVersion: '1.0.0',
      fixtureId,
      recordedAt: Date.now(),
      environment: {
        nodeVersion: process.version,
        engineVersion: '1.0.0',
        mockMode: true,
      },
      workflowPlan: JSON.parse(JSON.stringify(plan)),
      initialContext: {
        workflowId: context.workflowId,
        intent: context.userRequest.intent || 'unknown',
        variables: JSON.parse(JSON.stringify(context.variables || {})),
        rawVoiceInput: context.userRequest.rawVoiceInput,
      },
      expectedResult: {
        finalState: result.finalState,
        success: result.success,
        executedSteps: [...result.executedSteps],
        outputs: JSON.parse(JSON.stringify(result.outputs || {})),
      },
      recordedSteps: JSON.parse(JSON.stringify(recordedSteps)),
      auditRecordsSnapshot: JSON.parse(JSON.stringify(auditRecords)),
    };
  }

  /**
   * Save a fixture to disk as formatted JSON
   */
  public saveFixture(filePath: string, fixture: ReplayFixture): void {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(fixture, null, 2), 'utf-8');
  }

  /**
   * Load a fixture from disk
   */
  public loadFixture(filePath: string): ReplayFixture {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Replay fixture not found at path: ${filePath}`);
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as ReplayFixture;
  }

  /**
   * Deterministically replay a recorded fixture and verify matching outputs
   */
  public async replay(
    fixture: ReplayFixture,
    customOrchestrator?: WorkflowOrchestrator
  ): Promise<ReplayVerificationResult> {
    const replayToolExecutor = new MockToolExecutor();
    const replaySafetyGate = new SafetyGate();

    // Map recorded step outputs into mock tool configurations for deterministic playback
    for (const step of fixture.recordedSteps) {
      if (step.toolName && step.output !== undefined) {
        replayToolExecutor.configureMock(step.toolName, {
          mockHandler: () => step.output,
        });
      }
    }

    const orchestrator =
      customOrchestrator ??
      new WorkflowOrchestrator(replayToolExecutor, replaySafetyGate);

    // Auto-approve if the recorded step had approval granted
    orchestrator.on('approvalRequested', ({ stepId }) => {
      const recorded = fixture.recordedSteps.find((s) => s.stepId === stepId);
      const shouldApprove = recorded?.approvalGranted !== false;
      orchestrator.submitApproval(stepId, shouldApprove, 'Replay auto-response');
    });

    // Reconstruct clean initial context
    const context: WorkflowContext = {
      workflowId: fixture.initialContext.workflowId,
      name: `Replay: ${fixture.workflowPlan.name}`,
      userRequest: {
        requestId: `req_replay_${Date.now()}`,
        sessionId: 'sess_replay',
        rawVoiceInput: fixture.initialContext.rawVoiceInput,
        intent: fixture.initialContext.intent,
        timestamp: Date.now(),
      },
      appContext: {
        activeApplication: 'VS Code - Academia AI Co-Pilot',
        windowTitle: 'Deterministic Replay Environment',
        visibleContent: 'Replaying recorded run',
      },
      stepResults: {},
      variables: JSON.parse(JSON.stringify(fixture.initialContext.variables || {})),
      attemptsPerStep: {},
      approvals: {},
      logs: [],
      startTime: Date.now(),
    };

    const actualResult = await orchestrator.executeWorkflow(
      fixture.workflowPlan,
      context
    );

    // Verify determinism against recorded outputs
    const differences: string[] = [];
    const stepMatchDetails: Array<{
      stepId: string;
      matched: boolean;
      actualOutput?: unknown;
      expectedOutput?: unknown;
    }> = [];

    if (actualResult.finalState !== fixture.expectedResult.finalState) {
      differences.push(
        `Final state mismatch: expected '${fixture.expectedResult.finalState}', got '${actualResult.finalState}'`
      );
    }

    if (actualResult.success !== fixture.expectedResult.success) {
      differences.push(
        `Success status mismatch: expected ${fixture.expectedResult.success}, got ${actualResult.success}`
      );
    }

    // Check each recorded step output
    for (const recordedStep of fixture.recordedSteps) {
      const actualOutput = actualResult.outputs[recordedStep.stepId];
      const matched =
        recordedStep.output === undefined ||
        JSON.stringify(actualOutput) === JSON.stringify(recordedStep.output);

      stepMatchDetails.push({
        stepId: recordedStep.stepId,
        matched,
        actualOutput,
        expectedOutput: recordedStep.output,
      });

      if (!matched) {
        differences.push(`Output mismatch at step '${recordedStep.stepId}'`);
      }
    }

    const matchesRecorded = differences.length === 0;

    return {
      matchesRecorded,
      fixtureId: fixture.fixtureId,
      actualFinalState: actualResult.finalState,
      expectedFinalState: fixture.expectedResult.finalState,
      stepMatchDetails,
      differences: differences.length > 0 ? differences : undefined,
      actualResult,
    };
  }
}
