/**
 * Deterministic Replay Test Suite
 * Validates Week 4 Milestone D25-27:
 * - Loading and replaying recorded fixtures deterministically
 * - Verifying exact state, steps, and outputs reproduction
 * - Regression-free playback without live side-effects
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReplayEngine } from '../src/replay/ReplayEngine.js';
import { WorkflowOrchestrator } from '../src/scheduler/WorkflowOrchestrator.js';
import { MockToolExecutor } from '../src/tools/MockToolExecutor.js';
import { SafetyGate } from '../src/safety/SafetyGate.js';
import { WorkflowBuilder } from '../src/workflows/WorkflowBuilder.js';
import {
  WorkflowContext,
  WorkflowState,
  RiskLevel,
  StepType,
} from '../src/types/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FIXTURES_DIR = path.resolve(__dirname, '..', 'fixtures', 'replays');

describe('Week 4 (D25-27) Deterministic Replay Suite', () => {
  let replayEngine: ReplayEngine;

  beforeEach(() => {
    replayEngine = new ReplayEngine();
  });

  describe('1. Replaying Pre-recorded Fixtures', () => {
    it('should deterministically replay successful_academic_grading fixture', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'successful_academic_grading.json');
      const fixture = replayEngine.loadFixture(fixturePath);

      expect(fixture.fixtureId).toBe('fix_successful_grading_001');
      expect(fixture.workflowPlan.id).toBe('wf_grade_calculation');

      const verification = await replayEngine.replay(fixture);

      expect(verification.matchesRecorded).toBe(true);
      expect(verification.actualFinalState).toBe(WorkflowState.COMPLETED);
      expect(verification.actualFinalState).toBe(verification.expectedFinalState);
      expect(verification.differences).toBeUndefined();

      // Check step output matching
      const stepMatch = verification.stepMatchDetails.find((s) => s.stepId === 'step_calc');
      expect(stepMatch).toBeDefined();
      expect(stepMatch?.matched).toBe(true);
      expect((stepMatch?.actualOutput as { result: number }).result).toBe(91.6);
    });

    it('should deterministically replay rejected_sensitive_analysis fixture', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'rejected_sensitive_analysis.json');
      const fixture = replayEngine.loadFixture(fixturePath);

      const verification = await replayEngine.replay(fixture);

      expect(verification.matchesRecorded).toBe(true);
      expect(verification.actualFinalState).toBe(WorkflowState.FAILED);
      expect(verification.actualFinalState).toBe(verification.expectedFinalState);
      expect(verification.actualResult.executedSteps).toHaveLength(0);
    });

    it('should deterministically replay transient_failure_recovery fixture', async () => {
      const fixturePath = path.join(FIXTURES_DIR, 'transient_failure_recovery.json');
      const fixture = replayEngine.loadFixture(fixturePath);

      const verification = await replayEngine.replay(fixture);

      expect(verification.matchesRecorded).toBe(true);
      expect(verification.actualFinalState).toBe(WorkflowState.COMPLETED);
      expect((verification.actualResult.outputs.step_var as { result: number }).result).toBe(100);
    });
  });

  describe('2. Live Recording and Round-Trip Replay', () => {
    it('should record a live workflow run and replay it with 100% fidelity', async () => {
      const toolExecutor = new MockToolExecutor();
      const safetyGate = new SafetyGate();
      const orchestrator = new WorkflowOrchestrator(toolExecutor, safetyGate);

      const plan = new WorkflowBuilder('wf_roundtrip', 'Roundtrip Plan')
        .addReasoningStep('step_rsn', 'Analyze Query')
        .addToolStep('step_c1', 'First Calc', 'calculator', { expression: '50 + 25' }, {
          riskLevel: RiskLevel.A_INFORMATIONAL,
        })
        .addResponseStep('step_fin', 'Deliver Final Result')
        .addSequentialTransitions()
        .build();

      const context: WorkflowContext = {
        workflowId: 'wf_roundtrip',
        name: 'Live Context',
        userRequest: {
          requestId: 'req_live_1',
          sessionId: 'sess_live',
          rawVoiceInput: 'Compute 50 + 25',
          intent: 'arithmetic',
          timestamp: Date.now(),
        },
        appContext: {
          activeApplication: 'VS Code',
        },
        stepResults: {},
        variables: {},
        attemptsPerStep: {},
        approvals: {},
        logs: [],
        startTime: Date.now(),
      };

      // 1. Run live
      const liveResult = await orchestrator.executeWorkflow(plan, context);
      expect(liveResult.success).toBe(true);

      const recordedSteps = [
        {
          stepId: 'step_rsn',
          stepName: 'Analyze Query',
          output: liveResult.outputs.step_rsn,
          durationMs: 5,
        },
        {
          stepId: 'step_c1',
          stepName: 'First Calc',
          toolName: 'calculator',
          parameters: { expression: '50 + 25' },
          output: liveResult.outputs.step_c1,
          durationMs: 12,
        },
        {
          stepId: 'step_fin',
          stepName: 'Deliver Final Result',
          output: liveResult.outputs.step_fin,
          durationMs: 4,
        },
      ];

      // 2. Record to fixture
      const fixture = replayEngine.recordRun(plan, context, liveResult, recordedSteps);
      expect(fixture.fixtureId).toBeDefined();

      // 3. Replay from fixture
      const verification = await replayEngine.replay(fixture);
      expect(verification.matchesRecorded).toBe(true);
      expect(verification.actualFinalState).toBe(WorkflowState.COMPLETED);
    });
  });
});
