import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { createInMemoryRateLimiter } from '../middleware/rate-limit.middleware.js';
import {
  otpService,
  type RequestOtpInput,
  type RequestOtpResult
} from './otp.service.js';

const requestOtpSchema = z.object({
  token: z.string().trim().min(1).max(512)
}).strict();

const verifyOtpSchema = z.object({
  requestId: z.string().trim().min(1).max(128),
  otp: z.string().trim().regex(/^\d{6}$/)
}).strict();

type OtpRouterService = {
  requestOtp(input: RequestOtpInput): Promise<RequestOtpResult>;
  verifyOtp(requestId: string, otp: string): Promise<{ success: boolean; message: string }>;
};

export function createOtpRouter(service: OtpRouterService = otpService): Router {
  const router = Router();
  const localOtpRequestLimiter = createInMemoryRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 5
  });
  const localOtpVerifyLimiter = createInMemoryRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 5
  });

  router.post('/request', createRequestOtpHandler(service, localOtpRequestLimiter));
  router.post('/verify', createVerifyOtpHandler(service, localOtpVerifyLimiter));

  return router;
}

function createRequestOtpHandler(
  service: OtpRouterService,
  localOtpRequestLimiter: ReturnType<typeof createInMemoryRateLimiter>
): RequestHandler {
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
    } catch (error) {
      next(error);
    }
  };
}

function createVerifyOtpHandler(
  service: OtpRouterService,
  localOtpVerifyLimiter: ReturnType<typeof createInMemoryRateLimiter>
): RequestHandler {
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
    } catch (error) {
      next(error);
    }
  };
}

function createRequestRateLimitKey(token: string): string {
  return `otp-request:${token.toLowerCase()}`;
}

function createVerifyRateLimitKey(requestId: string): string {
  return `otp-verify:${requestId}`;
}

export const otpRouter = createOtpRouter();
