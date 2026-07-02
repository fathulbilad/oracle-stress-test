"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.apiRateLimitMiddleware = void 0;
exports.createRateLimitMiddleware = createRateLimitMiddleware;
function createRateLimitMiddleware(options) {
    const buckets = new Map();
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
exports.apiRateLimitMiddleware = createRateLimitMiddleware({
    windowMs: 5 * 60 * 1000,
    maxRequests: 100
});
