import { request } from '../helpers/test-request';
import { app } from '../../src/app';
import { sessionService } from '../../src/services/session.service';
import { SessionStatus, SessionEventType, SessionEvent } from '../../src/types/session.types';

describe('Concurrency & Event Isolation Integration Tests', () => {

  beforeEach(() => {
    sessionService.clearAllSessions();
  });

  afterAll(() => {
    sessionService.clearAllSessions();
  });

  it('should create multiple sessions in parallel without ID collisions or event leaking', async () => {
    const sessionCount = 6;
    const createPromises = Array.from({ length: sessionCount }).map((_, i) =>
      request(app)
        .post('/api/v1/sessions')
        .send({
          userId: `concurrent-user-${i + 1}`,
          autoStart: true,
          initialContext: {
            activeApplication: `App-${i + 1}`,
            windowTitle: `Window-${i + 1}`,
            documentType: 'typescript',
            visibleContentSnippet: `const snippet_${i + 1} = true;`
          }
        })
    );

    const responses = await Promise.all(createPromises);

    // All should be 201 Created
    responses.forEach((res, i) => {
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.userId).toBe(`concurrent-user-${i + 1}`);
      expect(res.body.data.status).toBe(SessionStatus.ACTIVE);
    });

    // Check unique session IDs
    const sessionIds = responses.map((r) => r.body.data.id);
    const uniqueIds = new Set(sessionIds);
    expect(uniqueIds.size).toBe(sessionCount);

    // Verify each session event store contains strictly its own events
    sessionIds.forEach((id) => {
      const events = sessionService.getSessionEvents(id);
      expect(events.length).toBeGreaterThanOrEqual(2); // session.created and session.active
      events.forEach((ev) => {
        expect(ev.sessionId).toBe(id);
      });

      // Verify sequence starts at 1 and increases monotonically
      expect(events[0].sequenceNumber).toBe(1);
      expect(events[1].sequenceNumber).toBe(2);
    });
  });

  it('should maintain strict event isolation under concurrent parallel interactions', async () => {
    // Create 3 parallel sessions
    const s1 = sessionService.createSession({ userId: 'user-alpha', autoStart: true });
    const s2 = sessionService.createSession({ userId: 'user-beta', autoStart: true });
    const s3 = sessionService.createSession({ userId: 'user-gamma', autoStart: true });

    // Track real-time events for each session separately
    const s1Events: SessionEvent[] = [];
    const s2Events: SessionEvent[] = [];
    const s3Events: SessionEvent[] = [];

    const unsub1 = sessionService.subscribeToSessionEvents(s1.id, (e) => s1Events.push(e));
    const unsub2 = sessionService.subscribeToSessionEvents(s2.id, (e) => s2Events.push(e));
    const unsub3 = sessionService.subscribeToSessionEvents(s3.id, (e) => s3Events.push(e));

    // Execute concurrent heterogeneous actions
    await Promise.all([
      // Session 1: Calculator interaction
      request(app)
        .post(`/api/v1/sessions/${s1.id}/interact`)
        .send({ promptText: 'Please calculate 10 + 20' }),

      // Session 2: Context update and pause
      request(app)
        .patch(`/api/v1/sessions/${s2.id}/context`)
        .send({ activeApplication: 'Chrome', windowTitle: 'PRD Docs' })
        .then(() => request(app).post(`/api/v1/sessions/${s2.id}/pause`)),

      // Session 3: Stop session
      request(app).post(`/api/v1/sessions/${s3.id}/stop`)
    ]);

    unsub1();
    unsub2();
    unsub3();

    // Verify S1 received only S1 events
    expect(s1Events.length).toBeGreaterThan(0);
    s1Events.forEach((ev) => {
      expect(ev.sessionId).toBe(s1.id);
      expect(ev.sessionId).not.toBe(s2.id);
      expect(ev.sessionId).not.toBe(s3.id);
    });

    // Verify S2 received only S2 events (context update and pause)
    expect(s2Events.length).toBeGreaterThan(0);
    s2Events.forEach((ev) => {
      expect(ev.sessionId).toBe(s2.id);
      expect(ev.sessionId).not.toBe(s1.id);
      expect(ev.sessionId).not.toBe(s3.id);
    });
    expect(s2Events.some((e) => e.type === SessionEventType.CONTEXT_UPDATED)).toBe(true);
    expect(s2Events.some((e) => e.type === SessionEventType.SESSION_PAUSED)).toBe(true);

    // Verify S3 received only S3 events (stopping, completed)
    expect(s3Events.length).toBeGreaterThan(0);
    s3Events.forEach((ev) => {
      expect(ev.sessionId).toBe(s3.id);
      expect(ev.sessionId).not.toBe(s1.id);
      expect(ev.sessionId).not.toBe(s2.id);
    });
    expect(s3Events.some((e) => e.type === SessionEventType.SESSION_COMPLETED)).toBe(true);

    // Verify stored event histories also have ZERO event leakage
    const s1Stored = sessionService.getSessionEvents(s1.id);
    const s2Stored = sessionService.getSessionEvents(s2.id);
    const s3Stored = sessionService.getSessionEvents(s3.id);

    s1Stored.forEach((e) => expect(e.sessionId).toBe(s1.id));
    s2Stored.forEach((e) => expect(e.sessionId).toBe(s2.id));
    s3Stored.forEach((e) => expect(e.sessionId).toBe(s3.id));
  });

  it('should maintain independent sequence counters for concurrent sessions without cross-contamination', () => {
    const sA = sessionService.createSession({ userId: 'user-A' });
    const sB = sessionService.createSession({ userId: 'user-B' });

    // Interleave events on both sessions
    sessionService.startSession(sA.id); // sA seq #2
    sessionService.startSession(sB.id); // sB seq #2
    sessionService.pauseSession(sA.id); // sA seq #3
    sessionService.recordEvent(sA.id, SessionEventType.AUDIO_INGESTED); // sA seq #4
    sessionService.pauseSession(sB.id); // sB seq #3
    sessionService.resumeSession(sA.id); // sA seq #5

    const sAEvents = sessionService.getSessionEvents(sA.id);
    const sBEvents = sessionService.getSessionEvents(sB.id);

    // Sequence numbers for sA must be exactly 1, 2, 3, 4, 5
    expect(sAEvents.map((e) => e.sequenceNumber)).toEqual([1, 2, 3, 4, 5]);

    // Sequence numbers for sB must be exactly 1, 2, 3
    expect(sBEvents.map((e) => e.sequenceNumber)).toEqual([1, 2, 3]);

    // Neither session sequence counter was corrupted or influenced by the other
    expect(sAEvents.every((e) => e.sessionId === sA.id)).toBe(true);
    expect(sBEvents.every((e) => e.sessionId === sB.id)).toBe(true);
  });
});
