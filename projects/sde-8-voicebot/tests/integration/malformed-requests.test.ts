import { request, TestResponse } from '../helpers/test-request';
import { app } from '../../src/app';
import { sessionService } from '../../src/services/session.service';
import { SessionStatus } from '../../src/types/session.types';

describe('Malformed Requests & Error Envelope Integration Tests', () => {
  beforeEach(() => {
    sessionService.clearAllSessions();
  });

  /**
   * Helper assertion: verifies the response strictly implements the typed error envelope
   * and guarantees NO stack trace is leaked in body or text.
   */
  const assertTypedErrorEnvelope = (res: TestResponse, expectedStatus: number, expectedCode?: string) => {
    expect(res.status).toBe(expectedStatus);
    expect(res.body.success).toBe(false);
    expect(typeof res.body.message).toBe('string');
    expect(res.body.error).toBeDefined();

    const err = res.body.error;
    expect(typeof err.code).toBe('string');
    if (expectedCode) {
      expect(err.code).toBe(expectedCode);
    }
    expect(typeof err.message_safe_for_user).toBe('string');
    expect(typeof err.retryable).toBe('boolean');
    expect(typeof err.correlation_id).toBe('string');
    expect(err.correlation_id.length).toBeGreaterThan(0);
    expect(err.details_redacted).toBeDefined();

    // CRITICAL: Must NEVER leak a stack trace to the client
    expect(res.body.stack).toBeUndefined();
    expect(err.stack).toBeUndefined();
    expect(res.text).not.toContain('    at ');
    expect(res.text).not.toContain('node_modules');
  };

  it('should return 400 VALIDATION_ERROR on missing mandatory userId in createSession', async () => {
    const res = await request(app)
      .post('/api/v1/sessions')
      .send({}); // missing userId

    assertTypedErrorEnvelope(res, 400, 'VALIDATION_ERROR');
    expect(res.body.error.message_safe_for_user).toContain('Validation failed');
  });

  it('should return 400 VALIDATION_ERROR on invalid type for userId', async () => {
    const res = await request(app)
      .post('/api/v1/sessions')
      .send({ userId: 99999 }); // number instead of string

    assertTypedErrorEnvelope(res, 400, 'VALIDATION_ERROR');
  });

  it('should return 400 VALIDATION_ERROR on empty userId string', async () => {
    const res = await request(app)
      .post('/api/v1/sessions')
      .send({ userId: '   ' });

    assertTypedErrorEnvelope(res, 400, 'VALIDATION_ERROR');
  });

  it('should return 404 SESSION_NOT_FOUND on non-existent session ID for start', async () => {
    const res = await request(app)
      .post('/api/v1/sessions/00000000-0000-0000-0000-000000000000/start')
      .send({});

    assertTypedErrorEnvelope(res, 404, 'SESSION_NOT_FOUND');
    expect(res.body.error.retryable).toBe(false);
  });

  it('should return 404 SESSION_NOT_FOUND on malformed non-UUID session path parameter', async () => {
    const res = await request(app)
      .post('/api/v1/sessions/malformed-non-uuid-session-id/pause')
      .send({});

    assertTypedErrorEnvelope(res, 404, 'SESSION_NOT_FOUND');
  });

  it('should return 404 SESSION_NOT_FOUND when streaming events for an invalid session ID', async () => {
    const res = await request(app)
      .get('/api/v1/sessions/non-existent-id/events');

    assertTypedErrorEnvelope(res, 404, 'SESSION_NOT_FOUND');
  });

  it('should return 404 NOT_FOUND on unknown route', async () => {
    const res = await request(app)
      .get('/api/v1/unsupported-endpoint-path');

    assertTypedErrorEnvelope(res, 404, 'NOT_FOUND');
    expect(res.body.error.message_safe_for_user).toContain('Endpoint not found');
  });

  it('should return 409 ILLEGAL_TRANSITION on illegal state transition (pausing a completed session)', async () => {
    const session = sessionService.createSession({ userId: 'test-user', autoStart: true });
    sessionService.stopSession(session.id); // transitions to COMPLETED terminal state

    const res = await request(app)
      .post(`/api/v1/sessions/${session.id}/pause`)
      .send({});

    assertTypedErrorEnvelope(res, 409, 'ILLEGAL_TRANSITION');
    expect(res.body.error.message_safe_for_user).toContain('terminal status');
  });

  it('should return 403 APPROVAL_REQUIRED on unapproved sensitive tool interaction', async () => {
    const session = sessionService.createSession({ userId: 'test-user', autoStart: true });

    const res = await request(app)
      .post(`/api/v1/sessions/${session.id}/interact`)
      .send({
        promptText: 'Please delete test.txt from system',
        humanApproved: false
      });

    assertTypedErrorEnvelope(res, 403, 'APPROVAL_REQUIRED');
    expect(res.body.error.message_safe_for_user).toContain('requires your approval');
  });

  it('should return 403 FORBIDDEN when request originates from outside local authorization boundary', async () => {
    const res = await request(app)
      .get('/api/v1/sessions')
      .set('x-forwarded-for', '198.51.100.24'); // external public IP

    assertTypedErrorEnvelope(res, 403, 'FORBIDDEN');
    expect(res.body.error.message_safe_for_user).toContain('authorization boundary');
  });

  it('should return 401 UNAUTHORIZED when strict auth is enforced and credentials are bad', async () => {
    const res = await request(app)
      .get('/api/v1/sessions')
      .set('Authorization', 'Bearer invalid-token-xyz');

    assertTypedErrorEnvelope(res, 401, 'UNAUTHORIZED');
  });

  it('should return 413 PAYLOAD_TOO_LARGE when body exceeds payload limit', async () => {
    // Generate body exceeding 100kb limit
    const hugeData = 'X'.repeat(105 * 1024);

    const res = await request(app)
      .post('/api/v1/sessions')
      .set('Content-Type', 'application/json')
      .send(`{"userId":"dev","data":"${hugeData}"}`);

    assertTypedErrorEnvelope(res, 413, 'PAYLOAD_TOO_LARGE');
  });
});
