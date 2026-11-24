import { Request, Response, NextFunction } from 'express';
import { sanitizePayload, loggerMiddleware } from '../../src/middleware/logger.middleware';
import { errorHandler, AppError } from '../../src/middleware/error.middleware';

describe('Log Hygiene & Privacy Protection Tests', () => {
  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  describe('sanitizePayload Sanitization Rules', () => {
    it('should redact keys, tokens, audio, transcript, and screen payloads', () => {
      const sensitiveData = {
        userId: 'dev-001',
        token: 'bearer-secret-token-xyz',
        tokens: ['refresh-token-1', 'refresh-token-2'],
        apiKey: 'sk-prod-999-secret-api-key',
        password: 'my-super-secret-password',
        authorization: 'Bearer secret_auth_header',
        audio: 'base64-pcm-audio-stream-data',
        audioBuffer: 'buffer-01010101',
        chunkBase64: 'UklGRi0AAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
        transcript: 'Doctor patient clinical conversation notes',
        transcription: 'Internal financial audit transcript',
        screen: 'screen-pixel-buffer',
        screenCapture: 'raw-png-base64-data',
        visibleContentSnippet: 'const AWS_SECRET_KEY = "AKIAIOSFODNN7EXAMPLE";',
        safeMetadata: {
          sessionName: 'workspace-session',
          nestedDetails: {
            secret: 'deeply-nested-key'
          }
        }
      };

      const sanitized: any = sanitizePayload(sensitiveData);

      // Verify safe data is preserved
      expect(sanitized.userId).toBe('dev-001');
      expect(sanitized.safeMetadata.sessionName).toBe('workspace-session');

      // Verify all sensitive keys and payloads are redacted
      expect(sanitized.token).toBe('[REDACTED]');
      expect(sanitized.tokens).toBe('[REDACTED]');
      expect(sanitized.apiKey).toBe('[REDACTED]');
      expect(sanitized.password).toBe('[REDACTED]');
      expect(sanitized.authorization).toBe('[REDACTED]');
      expect(sanitized.audio).toBe('[REDACTED]');
      expect(sanitized.audioBuffer).toBe('[REDACTED]');
      expect(sanitized.chunkBase64).toBe('[REDACTED]');
      expect(sanitized.transcript).toBe('[REDACTED]');
      expect(sanitized.transcription).toBe('[REDACTED]');
      expect(sanitized.screen).toBe('[REDACTED]');
      expect(sanitized.screenCapture).toBe('[REDACTED]');
      expect(sanitized.visibleContentSnippet).toBe('[REDACTED]');
      expect(sanitized.safeMetadata.nestedDetails.secret).toBe('[REDACTED]');

      // Check stringification contains no leaked secrets
      const jsonStr = JSON.stringify(sanitized);
      expect(jsonStr).not.toContain('bearer-secret-token-xyz');
      expect(jsonStr).not.toContain('sk-prod-999-secret-api-key');
      expect(jsonStr).not.toContain('my-super-secret-password');
      expect(jsonStr).not.toContain('AKIAIOSFODNN7EXAMPLE');
      expect(jsonStr).not.toContain('UklGRi0AAABXQVZF');
    });

    it('should handle arrays with sensitive objects', () => {
      const items = [
        { id: 1, key: 'secret-key-1' },
        { id: 2, chunkBase64: 'audio-data-2' }
      ];

      const result: any = sanitizePayload(items);
      expect(result[0].key).toBe('[REDACTED]');
      expect(result[1].chunkBase64).toBe('[REDACTED]');
    });
  });

  describe('Logger Middleware Output Hygiene', () => {
    it('proves the request logs contain no audio, transcript or screen payloads, and no keys or tokens', () => {
      let finishCallback: () => void = () => {};

      const mockReq: any = {
        method: 'POST',
        originalUrl: '/api/v1/sessions/123/interact',
        ip: '127.0.0.1',
        headers: {
          authorization: 'Bearer super-secret-auth-token-999',
          'x-api-key': 'topsecretkey123'
        },
        body: {
          chunkBase64: 'UklGRi0AAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=',
          promptText: 'Confidential corporate strategy discussion',
          visibleContentSnippet: 'API_SECRET="123456789"'
        },
        socket: { remoteAddress: '127.0.0.1' },
        get: jest.fn().mockReturnValue('Voicebot-Client/1.0')
      };

      const mockRes: any = {
        statusCode: 200,
        setHeader: jest.fn(),
        on: jest.fn().mockImplementation((event: string, cb: () => void) => {
          if (event === 'finish') {
            finishCallback = cb;
          }
        })
      };

      const mockNext: NextFunction = jest.fn();

      loggerMiddleware(mockReq as Request, mockRes as Response, mockNext);
      expect(mockNext).toHaveBeenCalled();

      // Trigger request finish
      finishCallback();

      expect(logSpy).toHaveBeenCalledTimes(1);
      const loggedJson = logSpy.mock.calls[0][0];
      const parsed = JSON.parse(loggedJson);

      // Verify log contains only structured metadata
      expect(parsed.method).toBe('POST');
      expect(parsed.path).toBe('/api/v1/sessions/123/interact');
      expect(parsed.statusCode).toBe(200);
      expect(parsed.correlationId).toBeDefined();

      // PROVE NO SENSITIVE DATA IS IN LOGS:
      // 1. No audio payload
      expect(loggedJson).not.toContain('UklGRi0AAABXQVZF');
      expect(loggedJson).not.toContain('chunkBase64');
      // 2. No screen or snippet payload
      expect(loggedJson).not.toContain('API_SECRET="123456789"');
      expect(loggedJson).not.toContain('visibleContentSnippet');
      // 3. No transcript payload
      expect(loggedJson).not.toContain('Confidential corporate strategy');
      // 4. No keys or tokens
      expect(loggedJson).not.toContain('super-secret-auth-token-999');
      expect(loggedJson).not.toContain('topsecretkey123');
    });

    it('proves error logs and error envelopes redact keys, tokens, audio and screen data', () => {
      const appErrorWithSensitiveDetails = new AppError(
        'Operation failed',
        400,
        'BAD_REQUEST',
        {
          attemptedKey: 'sk-secret-12345',
          audioBuffer: 'raw-voice-bytes',
          screenSnapshot: 'screen-dump-bytes',
          token: 'token-value'
        }
      );

      const mockReq: any = {
        method: 'POST',
        originalUrl: '/test',
        correlationId: 'test-corr-id',
        requestId: 'test-req-id',
        headers: {}
      };

      let jsonSent: any;
      const mockRes: any = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockImplementation((val) => {
          jsonSent = val;
        }),
        setHeader: jest.fn().mockReturnThis()
      };

      const mockNext: NextFunction = jest.fn();

      errorHandler(appErrorWithSensitiveDetails, mockReq as Request, mockRes as Response, mockNext);

      expect(jsonSent.error.details_redacted).toBeDefined();
      expect(jsonSent.error.details_redacted.attemptedKey).toBe('[REDACTED]');
      expect(jsonSent.error.details_redacted.audioBuffer).toBe('[REDACTED]');
      expect(jsonSent.error.details_redacted.token).toBe('[REDACTED]');

      const responseString = JSON.stringify(jsonSent.error.details_redacted);
      expect(responseString).not.toContain('sk-secret-12345');
      expect(responseString).not.toContain('raw-voice-bytes');
      expect(responseString).not.toContain('token-value');
    });
  });
});

