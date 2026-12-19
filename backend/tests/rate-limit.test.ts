import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import { createRateLimiter, resetAllRateLimitersForTests } from '../src/middleware/rateLimit';
import { errorHandler } from '../src/middleware/errorHandler';

describe('Auth & OTP Rate Limiter Middleware', () => {
  beforeEach(() => {
    resetAllRateLimitersForTests();
  });

  it('allows requests within the limit and returns 429 once exceeded', async () => {
    const app = express();
    const limiter = createRateLimiter({ windowMs: 60000, max: 2, keyPrefix: 'test-otp' });
    app.post('/otp', limiter, (_req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const server = app.listen(0);
    const port = (server.address() as { port: number }).port;
    try {
      const r1 = await fetch(`http://127.0.0.1:${port}/otp`, { method: 'POST' });
      const r2 = await fetch(`http://127.0.0.1:${port}/otp`, { method: 'POST' });
      const r3 = await fetch(`http://127.0.0.1:${port}/otp`, { method: 'POST' });

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(r3.status).toBe(429);
      expect(r3.headers.get('Retry-After')).toBeTruthy();
    } finally {
      server.close();
    }
  });
});
