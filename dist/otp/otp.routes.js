"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.otpRouter = void 0;
exports.createOtpRouter = createOtpRouter;
const express_1 = require("express");
const zod_1 = require("zod");
const rate_limit_middleware_js_1 = require("../middleware/rate-limit.middleware.js");
const otp_service_js_1 = require("./otp.service.js");
const requestOtpSchema = zod_1.z.object({
    token: zod_1.z.string().trim().min(1).max(512)
}).strict();
const verifyOtpSchema = zod_1.z.object({
    requestId: zod_1.z.string().trim().min(1).max(128),
    otp: zod_1.z.string().trim().regex(/^\d{6}$/)
}).strict();
function createOtpRouter(service = otp_service_js_1.otpService) {
    const router = (0, express_1.Router)();
    const localOtpRequestLimiter = (0, rate_limit_middleware_js_1.createInMemoryRateLimiter)({
        windowMs: 5 * 60 * 1000,
        maxRequests: 5
    });
    const localOtpVerifyLimiter = (0, rate_limit_middleware_js_1.createInMemoryRateLimiter)({
        windowMs: 5 * 60 * 1000,
        maxRequests: 5
    });
    router.post('/request', createRequestOtpHandler(service, localOtpRequestLimiter));
    router.post('/verify', createVerifyOtpHandler(service, localOtpVerifyLimiter));
    return router;
}
function createRequestOtpHandler(service, localOtpRequestLimiter) {
    return async (req, res, next) => {
        try {
            const parsedBody = requestOtpSchema.safeParse(req.body);
            if (!parsedBody.success) {
                res.status(400).json({
                    success: false,
                    message: 'Invalid request body'
                });
                return;
            }
            // Local POC only: this in-memory limiter is process-local and is not
            // sufficient for multi-node production. Production should use OpenResty
            // edge limiting plus Oracle attempt locking; Redis is intentionally not used.
            if (!localOtpRequestLimiter.consume(createRequestRateLimitKey(parsedBody.data.token))) {
                res.status(429).json({
                    success: false,
                    message: 'Too many requests'
                });
                return;
            }
            const result = await service.requestOtp(parsedBody.data);
            res.json(result);
        }
        catch (error) {
            next(error);
        }
    };
}
function createVerifyOtpHandler(service, localOtpVerifyLimiter) {
    return async (req, res, next) => {
        try {
            const parsedBody = verifyOtpSchema.safeParse(req.body);
            if (!parsedBody.success) {
                res.status(400).json({
                    success: false,
                    message: 'Invalid request body'
                });
                return;
            }
            const { requestId, otp } = parsedBody.data;
            // Local POC only: this in-memory limiter is process-local and is not
            // sufficient for multi-node production. Oracle remains the source of truth
            // for attempt counting and LOCKED status; Redis is intentionally not used.
            if (!localOtpVerifyLimiter.consume(createVerifyRateLimitKey(requestId))) {
                res.status(429).json({
                    success: false,
                    message: 'Too many requests'
                });
                return;
            }
            const result = await service.verifyOtp(requestId, otp);
            if (result.success) {
                res.json({
                    success: true,
                    message: result.message
                });
                return;
            }
            res.status(401).json({
                success: false,
                message: 'Invalid, expired, or already used OTP'
            });
        }
        catch (error) {
            next(error);
        }
    };
}
function createRequestRateLimitKey(token) {
    return `otp-request:${token.toLowerCase()}`;
}
function createVerifyRateLimitKey(requestId) {
    return `otp-verify:${requestId}`;
}
exports.otpRouter = createOtpRouter();
