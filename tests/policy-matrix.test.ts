/**
 * Policy Matrix Test Suite
 * Validates Week 4 Milestone D25-27:
 * Tests and enforces every single row of the Policy Matrix (tool × risk level × approval required).
 * Verifies permission scope enforcement, schema validations, and forbidden tool defense.
 * Academia AI Voice Co-Pilot - SDE-8 Agentic Workflow System (Week 4)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PolicyMatrix } from '../src/policy/PolicyMatrix.js';
import { RiskLevel } from '../src/types/safety.js';

describe('Week 4 (D25-27) Policy Matrix Enforcement Suite', () => {
  let policyMatrix: PolicyMatrix;

  beforeEach(() => {
    policyMatrix = new PolicyMatrix();
  });

  describe('1. Matrix Completeness & Definition Integrity', () => {
    it('should define all required policy matrix entries for harmless mock tools', () => {
      const matrix = policyMatrix.getMatrix();
      expect(matrix.length).toBeGreaterThanOrEqual(6);

      // Check calculator rows
      expect(policyMatrix.getEntry('calculator', RiskLevel.A_INFORMATIONAL)).toBeDefined();
      expect(policyMatrix.getEntry('calculator', RiskLevel.B_LOW_RISK)).toBeDefined();
      expect(policyMatrix.getEntry('calculator', RiskLevel.C_SENSITIVE)).toBeDefined();

      // Check summarize_text rows
      expect(policyMatrix.getEntry('summarize_text', RiskLevel.A_INFORMATIONAL)).toBeDefined();
      expect(policyMatrix.getEntry('summarize_text', RiskLevel.B_LOW_RISK)).toBeDefined();
      expect(policyMatrix.getEntry('summarize_text', RiskLevel.C_SENSITIVE)).toBeDefined();
    });
  });

  describe('2. Row-by-Row Policy Enforcement (Calculator)', () => {
    it('Row 1: calculator × Level A -> No approval, scopes [math:calculate, tools:read], idempotent', () => {
      const entry = policyMatrix.getEntry('calculator', RiskLevel.A_INFORMATIONAL)!;
      expect(entry.approvalRequired).toBe(false);
      expect(entry.isIdempotent).toBe(true);
      expect(entry.requiredScopes).toContain('math:calculate');

      const evaluation = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { expression: '10 + 20' },
        callerScopes: ['math:calculate', 'tools:read'],
      });

      expect(evaluation.allowed).toBe(true);
      expect(evaluation.approvalRequired).toBe(false);
    });

    it('Row 2: calculator × Level B -> No approval, scopes [math:calculate], allows precision param', () => {
      const entry = policyMatrix.getEntry('calculator', RiskLevel.B_LOW_RISK)!;
      expect(entry.approvalRequired).toBe(false);
      expect(entry.isIdempotent).toBe(true);
      expect(entry.allowedParameters).toContain('precision');

      const evaluation = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.B_LOW_RISK,
        parameters: { expression: '3.14159 * 2', precision: 2 },
        callerScopes: ['math:calculate'],
      });

      expect(evaluation.allowed).toBe(true);
      expect(evaluation.approvalRequired).toBe(false);
    });

    it('Row 3: calculator × Level C (Sensitive Grading) -> APPROVAL REQUIRED, 0 retries, academic:grades:write', () => {
      const entry = policyMatrix.getEntry('calculator', RiskLevel.C_SENSITIVE)!;
      expect(entry.approvalRequired).toBe(true);
      expect(entry.maxRetryAttempts).toBe(0); // 0 retries for high-stakes formulas
      expect(entry.requiredScopes).toContain('academic:grades:write');

      const evaluation = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.C_SENSITIVE,
        parameters: { expression: 'finalScore * 1.05', curveFactor: 'department_policy' },
        callerScopes: ['math:calculate', 'academic:grades:write'],
      });

      expect(evaluation.allowed).toBe(true);
      expect(evaluation.approvalRequired).toBe(true);
    });
  });

  describe('3. Row-by-Row Policy Enforcement (Summarize Text)', () => {
    it('Row 4: summarize_text × Level A -> No approval, scopes [text:summarize, tools:read]', () => {
      const entry = policyMatrix.getEntry('summarize_text', RiskLevel.A_INFORMATIONAL)!;
      expect(entry.approvalRequired).toBe(false);
      expect(entry.requiredScopes).toContain('text:summarize');

      const evaluation = policyMatrix.evaluate({
        toolName: 'summarize_text',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { text: 'Public syllabus content', maxTokens: 50 },
        callerScopes: ['text:summarize', 'tools:read'],
      });

      expect(evaluation.allowed).toBe(true);
      expect(evaluation.approvalRequired).toBe(false);
    });

    it('Row 5: summarize_text × Level B -> No approval, scopes [text:summarize], format param allowed', () => {
      const entry = policyMatrix.getEntry('summarize_text', RiskLevel.B_LOW_RISK)!;
      expect(entry.approvalRequired).toBe(false);
      expect(entry.allowedParameters).toContain('format');

      const evaluation = policyMatrix.evaluate({
        toolName: 'summarize_text',
        riskLevel: RiskLevel.B_LOW_RISK,
        parameters: { text: 'Course notes', format: 'bullet_points' },
        callerScopes: ['text:summarize'],
      });

      expect(evaluation.allowed).toBe(true);
      expect(evaluation.approvalRequired).toBe(false);
    });

    it('Row 6: summarize_text × Level C (Confidential Records) -> APPROVAL REQUIRED, academic:records:read', () => {
      const entry = policyMatrix.getEntry('summarize_text', RiskLevel.C_SENSITIVE)!;
      expect(entry.approvalRequired).toBe(true);
      expect(entry.maxRetryAttempts).toBe(0);
      expect(entry.requiredScopes).toContain('academic:records:read');

      const evaluation = policyMatrix.evaluate({
        toolName: 'summarize_text',
        riskLevel: RiskLevel.C_SENSITIVE,
        parameters: { text: 'Student psychological evaluation report', redactPii: true },
        callerScopes: ['text:summarize', 'academic:records:read'],
      });

      expect(evaluation.allowed).toBe(true);
      expect(evaluation.approvalRequired).toBe(true);
    });
  });

  describe('4. Negative Enforcement & Security Invariants', () => {
    it('should reject execution when caller lacks required permission scopes', () => {
      const evaluation = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.C_SENSITIVE,
        parameters: { expression: '100 * 2' },
        callerScopes: ['math:calculate'], // Missing academic:grades:write
      });

      expect(evaluation.allowed).toBe(false);
      expect(evaluation.code).toBe('INSUFFICIENT_SCOPES');
      expect(evaluation.violationReason).toContain('academic:grades:write');
    });

    it('should accept wildcard scopes (* or tools:*)', () => {
      const evalWildcard = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { expression: '1 + 1' },
        callerScopes: ['*'], // Global wildcard
      });
      expect(evalWildcard.allowed).toBe(true);

      const evalPrefix = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { expression: '1 + 1' },
        callerScopes: ['math:calculate', 'tools:*'], // Prefix wildcard for tools:read
      });
      expect(evalPrefix.allowed).toBe(true);
    });

    it('should reject forbidden dangerous tools with DISALLOWED_TOOL', () => {
      const dangerousList = ['bash', 'exec', 'powershell', 'send_email', 'smtp', 'raw_socket'];

      for (const dangerous of dangerousList) {
        const result = policyMatrix.evaluate({
          toolName: dangerous,
          riskLevel: RiskLevel.A_INFORMATIONAL,
          parameters: {},
        });
        expect(result.allowed).toBe(false);
        expect(result.code).toBe('DISALLOWED_TOOL');
      }
    });

    it('should reject unlisted parameters with MALICIOUS_PARAMETERS', () => {
      const result = policyMatrix.evaluate({
        toolName: 'calculator',
        riskLevel: RiskLevel.A_INFORMATIONAL,
        parameters: { expression: '1 + 1', hackerKey: 'payload' },
      });

      expect(result.allowed).toBe(false);
      expect(result.code).toBe('MALICIOUS_PARAMETERS');
      expect(result.violationReason).toContain("Parameter 'hackerKey' is not allowed");
    });
  });
});
