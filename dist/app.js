"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApp = createApp;
const express_1 = __importDefault(require("express"));
const error_middleware_js_1 = require("./middleware/error.middleware.js");
const rate_limit_middleware_js_1 = require("./middleware/rate-limit.middleware.js");
const otp_routes_js_1 = require("./otp/otp.routes.js");
function createApp() {
    const app = (0, express_1.default)();
    app.use(express_1.default.json({ limit: '1mb' }));
    app.get('/health', (_req, res) => {
        res.json({ success: true, status: 'ok' });
    });
    app.use('/api', rate_limit_middleware_js_1.apiRateLimitMiddleware);
    app.use('/api/otp', otp_routes_js_1.otpRouter);
    app.use(error_middleware_js_1.notFoundMiddleware);
    app.use(error_middleware_js_1.errorMiddleware);
    return app;
}
