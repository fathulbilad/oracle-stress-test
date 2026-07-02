"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.apiRateLimitMiddleware = void 0;
exports.createInMemoryRateLimiter = createInMemoryRateLimiter;
exports.createRateLimitMiddleware = createRateLimitMiddleware;
function createInMemoryRateLimiter(options) {
    const buckets = new Map();
    return {
        consume(key) {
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
function createRateLimitMiddleware(options) {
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
exports.apiRateLimitMiddleware = createRateLimitMiddleware({
    windowMs: 5 * 60 * 1000,
    maxRequests: 100
});
