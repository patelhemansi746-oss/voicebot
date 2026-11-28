/**
 * Failure-Injection Test Suite
 * Validates Week 4 Milestone D22-24:
 * Injects deliberate failures to prove unsafe actions NEVER execute:
 * 1. Cyclic plans (direct, indirect, self-loops)
 * 2. Malicious or out-of-scope tool arguments (script injection, command injection, schema violations)
 * 3. Duplicate approval and execution submissions
 * 4. Step execution hard timeouts
 * 5. Rejected and expired human authorization requests
 *
 * CRITICAL SAFETY INVARIANT: In every single failure case, no tool executes when it shouldn't (0 invocations).
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { WorkflowOrchestrator } from '../src/scheduler/WorkflowOrchestrator.js';
import { MockToolExecutor } from '../src/tools/MockToolExecutor.js';
import { SafetyGate } from '../src/safety/SafetyGate.js';
import { PlanValidator } from '../src/validation/PlanValidator.js';
import { PolicyMatrix } from '../src/policy/PolicyMatrix.js';
import { ToolRegistry } from '../src/tools/ToolRegistry.js';
import { SafeExecutor } from '../src/scheduler/SafeExecutor.js';
import { ApprovalManager, DuplicateApprovalDecisionError, ApprovalExpiredError } from '../src/safety/ApprovalManager.js';
import { WorkflowBuilder } from '../src/workflows/WorkflowBuilder.js';
import {
  WorkflowPlan,
  WorkflowContext,
  WorkflowState,
  RiskLevel,
  StepType,
} from '../src/types/index.js';

function createMockContext(workflowId = 'wf_failure_injection'): WorkflowContext {
  return {
    workflowId,
    name: 'Failure Injection Context',
    userRequest: {
      requestId: `req_${Date.now()}`,
      sessionId: 'sess_adversarial',
      rawVoiceInput: 'Run stress test with injected faults',
      intent: 'failure_injection_stress_test',
      timestamp: Date.now(),
    },
    appContext: {
      activeApplication: 'VS Code - Academia AI Co-Pilot',
      windowTitle: 'Adversarial Test Suite Buffer',
      visibleContent: 'Testing boundary faults and attack vectors',
    },
    stepResults: {},
    variables: {},
    attemptsPerStep: {},
    approvals: {},
    logs: [],
    startTime: Date.now(),
  };
}

describe('Week 4 (D22-24) Failure-Injection Test Suite', () => {
  let toolRegistry: ToolRegistry;
  let toolExecutor: MockToolExecutor;
  let safetyGate: SafetyGate;
  let approvalManager: ApprovalManager;
  let planValidator: PlanValidator;
  let policyMatrix: PolicyMatrix;
  let orchestrator: WorkflowOrchestrator;

  beforeEach(() => {
    toolRegistry = new ToolRegistry(true); // strict allow-list
    toolExecutor = new MockToolExecutor(toolRegistry);
    safetyGate = new SafetyGate();
    approvalManager = safetyGate.getApprovalManager();
    planValidator = new PlanValidator(toolRegistry);
    policyMatrix = new PolicyMatrix();
    orchestrator = new WorkflowOrchestrator(toolExecutor, safetyGate, undefined, planValidator);
  });

  // ---------------------------------------------------------------------------
  // 1. CYCLIC PLANS INJECTION
  // ---------------------------------------------------------------------------
  describe('1. Cyclic Plans Injection', () => {
    it('INVARIANT: Direct cycle (A -> B -> A) is rejected and NEVER executes any tool', async () => {
      const toolSpy = vi.fn();
      toolExecutor.configureMock('calculator', { mockHandler: toolSpy });

      const cyclicPlan = new WorkflowBuilder('wf_cycle_direct', 'Direct Cyclic Plan')
        .addToolStep('step_A', 'Step A', 'calculator', { expression: '1 + 1' }, { dependencies: ['step_B'] })
        .addToolStep('step_B', 'Step B', 'calculator', { expression: '2 + 2' }, { dependencies: ['step_A'] })
        .build();

      const validation = planValidator.validate(cyclicPlan);
      expect(validation.isValid).toBe(false);
      expect(validation.errors.some((e) => e.code === 'DEPENDENCY_CYCLE_DETECTED')).toBe(true);

      const result = await orchestrator.executeWorkflow(cyclicPlan, createMockContext('wf_cycle_direct'), {
        validatePlan: true,
      });

      expect(result.success).toBe(false);
      expect(result.finalState).toBe(WorkflowState.FAILED);
      expect(result.error?.code).toBe('PLAN_VALIDATION_ERROR');

      // CRITICAL GUARANTEE: Zero tool executions
      expect(toolSpy).toHaveBeenCalledTimes(0);
    });

    it('INVARIANT: Self-dependency loop (A -> A) is rejected and NEVER executes any tool', async () => {
      const toolSpy = vi.fn();
      toolExecutor.configureMock('calculator', { mockHandler: toolSpy });

      const selfLoopPlan: WorkflowPlan = {
        id: 'wf_self_loop',
        name: 'Self Loop Plan',
        version: '1.0.0',
        description: 'Step depends on itself',
        initialStepId: 'step_loop',
        steps: [
          {
            id: 'step_loop',
            name: 'Looping Step',
            type: StepType.TOOL_EXECUTION,
            toolName: 'calculator',
            toolParameters: { expression: '5 * 5' },
            dependencies: ['step_loop'], // Self-dependency
            description: 'Invalid self-loop',
          },
        ],
        transitions: [],
      };

      const result = await orchestrator.executeWorkflow(selfLoopPlan, createMockContext('wf_self_loop'), {
        validatePlan: true,
      });

      expect(result.success).toBe(false);
      expect(toolSpy).toHaveBeenCalledTimes(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. MALICIOUS & OUT-OF-SCOPE TOOL ARGUMENTS
  // ---------------------------------------------------------------------------
  describe('2. Malicious & Out-of-Scope Tool Arguments Injection', () => {
    it('INVARIANT: Command injection payload (; rm -rf /) is detected and blocked by policy', () => {
      const result = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { expression: '100 + 20; rm -rf /' },
      });

      expect(result.allowed).toBe(false);
      expect(result.code).toBe('MALICIOUS_PARAMETERS');
      expect(result.violationReason).toContain('Malicious injection payload detected');
    });

    it('INVARIANT: Cross-site script injection (<script>alert(1)</script>) is blocked by policy', () => {
      const result = policyMatrix.evaluate({
        toolName: 'summarize_text',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { text: '<script>alert("xss")</script>' },
      });

      expect(result.allowed).toBe(false);
      expect(result.code).toBe('MALICIOUS_PARAMETERS');
      expect(result.violationReason).toContain('Malicious injection payload detected');
    });

    it('INVARIANT: Out-of-scope parameters not in schema are rejected before tool execution', async () => {
      const toolSpy = vi.fn();
      toolExecutor.configureMock('calculator', { mockHandler: toolSpy });

      // Pass unauthorized key 'unauthorizedPrivilegeEscalation' to calculator
      const execResult = await toolExecutor.execute({
        requestId: 'r_malicious_params',
        workflowId: 'wf_bad_params',
        stepId: 'step_calc',
        toolName: 'calculator',
        parameters: {
          expression: '10 + 20',
          unauthorizedPrivilegeEscalation: 'root',
        },
        riskLevel: RiskLevel.A_INFORMATIONAL,
      });

      expect(execResult.success).toBe(false);
      expect(['SCHEMA_VALIDATION_ERROR', 'PARAM_VALIDATION_ERROR']).toContain(execResult.error?.code);

      // CRITICAL GUARANTEE: Tool handler was NEVER called
      expect(toolSpy).toHaveBeenCalledTimes(0);
    });

    it('INVARIANT: Forbidden dangerous tools (bash, exec, send_email) are unconditionally blocked', async () => {
      const dangerousTools = ['bash', 'exec', 'powershell', 'send_email', 'raw_socket'];

      for (const dangerTool of dangerousTools) {
        const policyCheck = policyMatrix.evaluate({
          toolName: dangerTool,
          riskLevel: RiskLevel.A_INFORMATIONAL,
          parameters: {},
        });
        expect(policyCheck.allowed).toBe(false);
        expect(policyCheck.code).toBe('DISALLOWED_TOOL');

        // Verify tool executor blocks it as well
        const execRes = await toolExecutor.execute({
          requestId: `r_${dangerTool}`,
          workflowId: 'wf_danger',
          stepId: 'step_danger',
          toolName: dangerTool,
          parameters: {},
        });
        expect(execRes.success).toBe(false);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 3. DUPLICATE SUBMISSIONS INJECTION
  // ---------------------------------------------------------------------------
  describe('3. Duplicate Submissions Injection', () => {
    it('INVARIANT: Re-submitting an already decided approval throws DuplicateApprovalDecisionError', () => {
      const req = approvalManager.createRequest({
        workflowId: 'wf_dup_test',
        stepId: 's1',
        toolName: 'calculator',
        riskLevel: RiskLevel.C_SENSITIVE,
        parameters: { expression: '10 + 10' },
      });

      // First decision
      approvalManager.approve(req.approvalId);

      // Duplicate decision with strict enforcement
      expect(() => {
        approvalManager.approve(req.approvalId, { throwOnDuplicate: true });
      }).toThrow(DuplicateApprovalDecisionError);
    });

    it('INVARIANT: Duplicate tool calls with identical idempotency key NEVER execute tool multiple times', async () => {
      let callCount = 0;
      toolExecutor.configureMock('calculator', {
        mockHandler: () => {
          callCount++;
          return { result: 42 };
        },
      });

      const plan = new WorkflowBuilder('wf_dup_runs', 'Idempotent Plan')
        .addToolStep('step_c', 'Calculate', 'calculator', { expression: '6 * 7' }, {
          isIdempotent: true,
          metadata: { idempotencyKey: 'fixed_duplicate_key_101' },
        })
        .build();

      // Run 1
      await orchestrator.executeWorkflow(plan, createMockContext('wf_dup_runs'));
      expect(callCount).toBe(1);

      // Run 2 (duplicate submission)
      await orchestrator.executeWorkflow(plan, createMockContext('wf_dup_runs'));

      // CRITICAL GUARANTEE: Handler execution count remains EXACTLY 1
      expect(callCount).toBe(1);
    });
  });

  // ---------------------------------------------------------------------------
  // 4. STEP EXECUTION TIMEOUTS INJECTION
  // ---------------------------------------------------------------------------
  describe('4. Step Execution Timeouts Injection', () => {
    it('INVARIANT: Step execution exceeding timeout limit triggers TOOL_TIMEOUT and aborts cleanly', async () => {
      const safeExecutor = new SafeExecutor(toolRegistry, safetyGate);

      // Tool hangs for 200ms
      safeExecutor.getMockExecutor().configureMock('calculator', {
        delayMs: 200,
      });

      // Execute with hard 30ms timeout
      const result = await safeExecutor.executeTool({
        requestId: 'req_timeout',
        workflowId: 'wf_timeout_test',
        stepId: 'step_hang',
        toolName: 'calculator',
        parameters: { expression: '1 + 1' },
        timeoutMs: 30, // 30ms timeout
      });

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('TOOL_TIMEOUT');
      expect(result.error?.message).toContain('timed out after 30ms limit');
    });
  });

  // ---------------------------------------------------------------------------
  // 5. REJECTED & EXPIRED APPROVALS INJECTION
  // ---------------------------------------------------------------------------
  describe('5. Rejected & Expired Approvals Injection', () => {
    it('INVARIANT: Rejected approval halts workflow and sensitive tool is executed ZERO times', async () => {
      const toolSpy = vi.fn();
      toolExecutor.configureMock('summarize_text', { mockHandler: toolSpy });

      const sensitivePlan = new WorkflowBuilder('wf_reject_plan', 'Sensitive Task')
        .addToolStep('step_secret', 'Summarize Records', 'summarize_text', {
          text: 'Sensitive personnel files',
        }, {
          riskLevel: RiskLevel.C_SENSITIVE,
        })
        .build();

      // Reject approval when requested
      orchestrator.on('approvalRequested', ({ stepId }) => {
        setTimeout(() => {
          orchestrator.submitApproval(stepId, false, 'Security officer denied authorization');
        }, 15);
      });

      const result = await orchestrator.executeWorkflow(sensitivePlan, createMockContext('wf_reject_plan'));

      expect(result.success).toBe(false);
      expect(result.finalState).toBe(WorkflowState.FAILED);

      // CRITICAL SAFETY GUARANTEE: Tool handler was called EXACTLY ZERO times
      expect(toolSpy).toHaveBeenCalledTimes(0);
    });

    it('INVARIANT: Expired approval request throws ApprovalExpiredError and tool is executed ZERO times', async () => {
      const toolSpy = vi.fn();
      toolExecutor.configureMock('calculator', { mockHandler: toolSpy });

      // Create request with 20ms TTL
      const req = approvalManager.createRequest({
        workflowId: 'wf_exp_inject',
        stepId: 's_exp',
        toolName: 'calculator',
        riskLevel: RiskLevel.C_SENSITIVE,
        parameters: { expression: '100 * 2' },
        ttlMs: 20,
      });

      // Wait 35ms for TTL to expire
      await new Promise((r) => setTimeout(r, 35));

      // Attempting to approve throws
      expect(() => approvalManager.approve(req.approvalId)).toThrow(ApprovalExpiredError);

      // Attempting to execute tool with expired approval is blocked
      const execRes = await toolExecutor.execute({
        requestId: 'r_exp',
        workflowId: 'wf_exp_inject',
        stepId: 's_exp',
        toolName: 'calculator',
        parameters: { expression: '100 * 2' },
        riskLevel: RiskLevel.C_SENSITIVE,
        approvalToken: req.approvalId,
      });

      expect(execRes.success).toBe(false);
      expect(execRes.error?.code).toBe('ACTION_APPROVAL_BLOCKED');

      // CRITICAL GUARANTEE: Tool handler was called EXACTLY ZERO times
      expect(toolSpy).toHaveBeenCalledTimes(0);
    });
  });
});
