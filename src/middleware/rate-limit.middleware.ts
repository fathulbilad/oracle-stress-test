import type { Request, RequestHandler } from 'express';

type RateLimitOptions = {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
};

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

export type InMemoryRateLimiter = {
  consume(key: string): boolean;
};

export function createInMemoryRateLimiter(options: RateLimitOptions): InMemoryRateLimiter {
  const buckets = new Map<string, RateLimitEntry>();

  return {
    consume(key: string): boolean {
      const now = Date.now();
      const current = buckets.get(key);

      if (!current || current.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + options.windowMs });
        return true;
      }

      if (current.count >= options.maxRequests) {
        return false;
      }

      current.count += 1;
      return true;
    }
  };
}

export function createRateLimitMiddleware(options: RateLimitOptions): RequestHandler {
  const limiter = createInMemoryRateLimiter(options);

  return (req, res, next) => {
    const key = options.keyGenerator?.(req) ?? req.ip ?? 'unknown';

    if (!limiter.consume(key)) {
      res.status(429).json({
        success: false,
        message: 'Too many requests'
      });
      return;
    }

    next();
  };
}

export const apiRateLimitMiddleware = createRateLimitMiddleware({
  windowMs: 5 * 60 * 1000,
  maxRequests: 100
});
