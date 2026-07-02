"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.otpService = exports.OtpService = void 0;
const node_crypto_1 = require("node:crypto");
const env_js_1 = require("../config/env.js");
const otp_repository_js_1 = require("./otp.repository.js");
const otp_utils_js_1 = require("./otp.utils.js");
class OtpService {
    repository;
    options;
    constructor(repository = otp_repository_js_1.otpRepository, options = {
        expireSeconds: env_js_1.env.OTP_EXPIRE_SECONDS,
        maxAttempt: env_js_1.env.OTP_MAX_ATTEMPT,
        otpSecret: env_js_1.env.OTP_SECRET,
        localTestMode: process.env.NODE_ENV !== 'production',
        resolveEmailToken: resolveEmailTokenForLocalPoc
    }) {
        this.repository = repository;
        this.options = options;
    }
    async requestOtp(input) {
        const emailToken = input.token.trim();
        const tokenDetails = this.options.resolveEmailToken(emailToken);
        const requestId = (0, node_crypto_1.randomUUID)();
        const otp = (0, otp_utils_js_1.generateOtp)();
        const otpHash = (0, otp_utils_js_1.hashOtp)(otp, requestId, this.options.otpSecret);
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
            maskedEmail: (0, otp_utils_js_1.maskEmail)(tokenDetails.email),
            ...(this.options.localTestMode ? { otpForLocalTest: otp } : {})
        };
    }
    async verifyOtp(requestId, otp) {
        const otpHash = (0, otp_utils_js_1.hashOtp)(otp, requestId, this.options.otpSecret);
        return this.repository.verifyOtp(requestId, otpHash);
    }
}
exports.OtpService = OtpService;
function resolveEmailTokenForLocalPoc(_token) {
    return { email: 'noreply@example.com' };
}
exports.otpService = new OtpService();
