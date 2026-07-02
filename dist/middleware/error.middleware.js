"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorMiddleware = exports.notFoundMiddleware = void 0;
const notFoundMiddleware = (req, res) => {
    res.status(404).json({
        success: false,
        message: `Route ${req.method} ${req.originalUrl} not found`
    });
};
exports.notFoundMiddleware = notFoundMiddleware;
const errorMiddleware = (err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({
        success: false,
        message: 'Internal server error'
    });
};
exports.errorMiddleware = errorMiddleware;
