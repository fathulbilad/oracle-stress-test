import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import {
  otpRepository,
  type CreateOtpRequestInput,
  type OtpVerificationResult
} from './otp.repository.js';
import { generateOtp, hashOtp, maskEmail } from './otp.utils.js';

export type RequestOtpInput = {
  token: string;
};

export type RequestOtpResult = {
  success: true;
  requestId: string;
  maskedEmail: string;
  otpForLocalTest?: string;
};

type OtpRequestRepository = {
  createOtpRequest(input: CreateOtpRequestInput): Promise<void>;
  verifyOtp(requestId: string, otpHash: string): Promise<OtpVerificationResult>;
};

type EmailTokenDetails = {
  email: string;
};

type OtpServiceOptions = {
  expireSeconds: number;
  maxAttempt: number;
  otpSecret: string;
  localTestMode: boolean;
  resolveEmailToken: (token: string) => EmailTokenDetails;
};

export class OtpService {
  constructor(
    private readonly repository: OtpRequestRepository = otpRepository,
    private readonly options: OtpServiceOptions = {
      expireSeconds: env.OTP_EXPIRE_SECONDS,
      maxAttempt: env.OTP_MAX_ATTEMPT,
      otpSecret: env.OTP_SECRET,
      localTestMode: process.env.NODE_ENV !== 'production',
      resolveEmailToken: resolveEmailTokenForLocalPoc
    }
  ) {}

  async requestOtp(input: RequestOtpInput): Promise<RequestOtpResult> {
    const emailToken = input.token.trim();
    const tokenDetails = this.options.resolveEmailToken(emailToken);
    const requestId = randomUUID();
    const otp = generateOtp();
    const otpHash = hashOtp(otp, requestId, this.options.otpSecret);
    const expiresAt = new Date(Date.now() + this.options.expireSeconds * 1000);

    await this.repository.createOtpRequest({
      requestId,
      email: tokenDetails.email,
      emailToken,
      otpHash,
      expiresAt,
      maxAttempt: this.options.maxAttempt
    });

    return {
      success: true,
      requestId,
      maskedEmail: maskEmail(tokenDetails.email),
      ...(this.options.localTestMode ? { otpForLocalTest: otp } : {})
    };
  }

  async verifyOtp(requestId: string, otp: string): Promise<OtpVerificationResult> {
    const otpHash = hashOtp(otp, requestId, this.options.otpSecret);
    return this.repository.verifyOtp(requestId, otpHash);
  }
}

function resolveEmailTokenForLocalPoc(_token: string): EmailTokenDetails {
  return { email: 'noreply@example.com' };
}

export const otpService = new OtpService();
