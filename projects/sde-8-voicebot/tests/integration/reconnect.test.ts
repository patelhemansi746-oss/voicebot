import { request } from '../helpers/test-request';
import { app } from '../../src/app';
import { sessionService } from '../../src/services/session.service';
import { SessionEventType } from '../../src/types/session.types';

describe('Event Replay & Reconnect Integration Tests', () => {

  beforeEach(() => {
    sessionService.clearAllSessions();
  });

  afterAll(() => {
    sessionService.clearAllSessions();
  });

  it('should replay historical events with sequence numbers and handle reconnect without gaps or duplicates', async () => {
    // 1. Create and populate a session with a rich series of lifecycle and interaction events
    const session = sessionService.createSession({ userId: 'reconnect-dev' });
    sessionService.startSession(session.id); // Seq 2

    // Record interaction events
    sessionService.recordEvent(session.id, SessionEventType.AUDIO_INGESTED, { format: 'pcm16', durationMs: 800 }); // Seq 3
    sessionService.recordEvent(session.id, SessionEventType.TRANSCRIPTION_COMPLETED, { text: 'calculate 2 + 2' }); // Seq 4
    sessionService.recordEvent(session.id, SessionEventType.REASONING_COMPLETED, { intent: 'EXECUTE_TOOL' }); // Seq 5
    sessionService.recordEvent(session.id, SessionEventType.TOOL_EXECUTING, { tool: 'calculator' }); // Seq 6
    sessionService.recordEvent(session.id, SessionEventType.TOOL_COMPLETED, { result: 4 }); // Seq 7
    sessionService.recordEvent(session.id, SessionEventType.INTERACTION_COMPLETED, { finalResponse: '4' }); // Seq 8
    sessionService.pauseSession(session.id); // Seq 9
    sessionService.resumeSession(session.id); // Seq 10
    sessionService.stopSession(session.id); // Seq 11 (stopping) & Seq 12 (completed)

    // 2. Query entire history
    const allEvents = sessionService.getSessionEvents(session.id);
    expect(allEvents.length).toBe(12);

    // Verify sequences are strictly monotonic 1..12
    const sequenceNumbers = allEvents.map((e) => e.sequenceNumber);
    expect(sequenceNumbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

    // Verify zero duplicate IDs
    const eventIds = allEvents.map((e) => e.id);
    const uniqueIds = new Set(eventIds);
    expect(uniqueIds.size).toBe(12);

    // 3. Test reconnect with sequence offset (sinceSequence = 4)
    const replayedAfter4 = sessionService.getSessionEvents(session.id, 4);
    expect(replayedAfter4.length).toBe(8); // 12 - 4 = 8
    expect(replayedAfter4.map((e) => e.sequenceNumber)).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);

    // Verify zero gaps in replayed events
    for (let i = 0; i < replayedAfter4.length; i++) {
      expect(replayedAfter4[i].sequenceNumber).toBe(5 + i);
    }

    // 4. Test reconnect with up-to-date sequence (sinceSequence = 12)
    const replayedAfter12 = sessionService.getSessionEvents(session.id, 12);
    expect(replayedAfter12.length).toBe(0); // Zero duplicate replay

    // 5. Test SSE endpoint with Last-Event-ID header
    const sseResponse = await request(app)
      .get(`/api/v1/sessions/${session.id}/events`)
      .set('Last-Event-ID', '8');

    expect(sseResponse.status).toBe(200);
    expect(sseResponse.headers['content-type']).toContain('text/event-stream');

    const bodyText = sseResponse.text;
    // Must contain sequences 9, 10, 11, 12
    expect(bodyText).toContain('id: 9');
    expect(bodyText).toContain('id: 10');
    expect(bodyText).toContain('id: 11');
    expect(bodyText).toContain('id: 12');

    // Must NOT contain sequences 1 through 8
    expect(bodyText).not.toContain('id: 1\n');
    expect(bodyText).not.toContain('id: 2\n');
    expect(bodyText).not.toContain('id: 3\n');
    expect(bodyText).not.toContain('id: 4\n');
    expect(bodyText).not.toContain('id: 5\n');
    expect(bodyText).not.toContain('id: 6\n');
    expect(bodyText).not.toContain('id: 7\n');
    expect(bodyText).not.toContain('id: 8\n');

    // 6. Test SSE endpoint with ?since= query parameter
    const queryResponse = await request(app)
      .get(`/api/v1/sessions/${session.id}/events?since=10`);

    expect(queryResponse.status).toBe(200);
    const queryText = queryResponse.text;
    expect(queryText).toContain('id: 11');
    expect(queryText).toContain('id: 12');
    expect(queryText).not.toContain('id: 10\n');
  });

  it('should stream newly emitted live events after reconnect replay with contiguous sequences', async () => {
    const session = sessionService.createSession({ userId: 'live-stream-dev', autoStart: true }); // Seq 1, 2

    // Client connects with Last-Event-ID = 1
    const replayed = sessionService.getSessionEvents(session.id, 1);
    expect(replayed.length).toBe(1);
    expect(replayed[0].sequenceNumber).toBe(2);

    // Now emit live events
    const liveEvents: any[] = [];
    const unsubscribe = sessionService.subscribeToSessionEvents(session.id, (e) => {
      liveEvents.push(e);
    });

    sessionService.pauseSession(session.id); // Seq 3
    sessionService.resumeSession(session.id); // Seq 4

    unsubscribe();

    expect(liveEvents.length).toBe(2);
    expect(liveEvents[0].sequenceNumber).toBe(3);
    expect(liveEvents[1].sequenceNumber).toBe(4);
    expect(liveEvents[0].type).toBe(SessionEventType.SESSION_PAUSED);
    expect(liveEvents[1].type).toBe(SessionEventType.SESSION_RESUMED);
  });
});
