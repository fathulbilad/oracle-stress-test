"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateOtp = generateOtp;
exports.hashOtp = hashOtp;
exports.maskEmail = maskEmail;
const node_crypto_1 = require("node:crypto");
function generateOtp() {
    return String((0, node_crypto_1.randomInt)(0, 1_000_000)).padStart(6, '0');
}
function hashOtp(otp, requestId, secret) {
    return (0, node_crypto_1.createHmac)('sha256', secret).update(`${otp}${requestId}`).digest('hex');
}
function maskEmail(email) {
    const [localPart, domain] = email.split('@');
    if (!localPart || !domain) {
        return email;
    }
    if (localPart.length <= 1) {
        return `*@${domain}`;
    }
    if (localPart.length === 2) {
        return `${localPart[0]}*@${domain}`;
    }
    return `${localPart[0]}${'*'.repeat(localPart.length - 2)}${localPart.at(-1)}@${domain}`;
}
