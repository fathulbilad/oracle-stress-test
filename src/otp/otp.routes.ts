import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  otpService,
  type RequestOtpInput,
  type RequestOtpResult
} from './otp.service.js';

const requestOtpSchema = z.object({
  token: z.string().trim().min(1)
});

const verifyOtpSchema = z.object({
  requestId: z.string().trim().min(1),
  otp: z.string().regex(/^\d{6}$/)
});

type OtpRouterService = {
  requestOtp(input: RequestOtpInput): Promise<RequestOtpResult>;
  verifyOtp(requestId: string, otp: string): Promise<{ success: boolean; message: string }>;
};

export function createOtpRouter(service: OtpRouterService = otpService): Router {
  const router = Router();

  router.post('/request', createRequestOtpHandler(service));
  router.post('/verify', createVerifyOtpHandler(service));

  return router;
}

function createRequestOtpHandler(service: OtpRouterService): RequestHandler {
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

      const result = await service.requestOtp(parsedBody.data);
      res.json(result);
    } catch (error) {
      next(error);
    }
  };
}

function createVerifyOtpHandler(service: OtpRouterService): RequestHandler {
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

export const otpRouter = createOtpRouter();
