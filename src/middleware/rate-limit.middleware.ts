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

export function createRateLimitMiddleware(options: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, RateLimitEntry>();

  return (req, res, next) => {
    const now = Date.now();
    const key = options.keyGenerator?.(req) ?? req.ip ?? 'unknown';
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (current.count >= options.maxRequests) {
      res.status(429).json({
        success: false,
        message: 'Too many requests'
      });
      return;
    }

    current.count += 1;
    next();
  };
}

export const apiRateLimitMiddleware = createRateLimitMiddleware({
  windowMs: 5 * 60 * 1000,
  maxRequests: 100
});
