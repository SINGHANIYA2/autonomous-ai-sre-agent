import { Request, Response, NextFunction } from 'express';
import { TooManyRequestsError } from '../shared/errors';

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix: string;
  keyFn?: (req: Request) => string;
}

const stores = new Map<string, Map<string, Bucket>>();

export function createRateLimiter(options: RateLimitOptions) {
  const store = new Map<string, Bucket>();
  stores.set(options.keyPrefix, store);

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const clientKey = options.keyFn ? options.keyFn(req) : req.ip || 'unknown';
    const fullKey = `${options.keyPrefix}:${clientKey}`;

    const existing = store.get(fullKey);
    if (!existing || existing.resetAt <= now) {
      store.set(fullKey, { count: 1, resetAt: now + options.windowMs });
      res.setHeader('X-RateLimit-Limit', String(options.max));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - 1)));
      next();
      return;
    }

    existing.count += 1;
    const remaining = Math.max(0, options.max - existing.count);
    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (existing.count > options.max) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      next(new TooManyRequestsError(`Rate limit exceeded. Retry in ${retryAfterSec}s.`));
      return;
    }

    next();
  };
}

export function resetAllRateLimitersForTests(): void {
  for (const store of stores.values()) {
    store.clear();
  }
}
