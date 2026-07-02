"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.otpRouter = void 0;
exports.createOtpRouter = createOtpRouter;
const express_1 = require("express");
const zod_1 = require("zod");
const otp_service_js_1 = require("./otp.service.js");
const requestOtpSchema = zod_1.z.object({
    token: zod_1.z.string().trim().min(1)
});
const verifyOtpSchema = zod_1.z.object({
    requestId: zod_1.z.string().trim().min(1),
    otp: zod_1.z.string().regex(/^\d{6}$/)
});
function createOtpRouter(service = otp_service_js_1.otpService) {
    const router = (0, express_1.Router)();
    router.post('/request', createRequestOtpHandler(service));
    router.post('/verify', createVerifyOtpHandler(service));
    return router;
}
function createRequestOtpHandler(service) {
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
        }
        catch (error) {
            next(error);
        }
    };
}
function createVerifyOtpHandler(service) {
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
        }
        catch (error) {
            next(error);
        }
    };
}
exports.otpRouter = createOtpRouter();
