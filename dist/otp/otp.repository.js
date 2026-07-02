"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.otpRepository = exports.OtpRepository = void 0;
const oracle_js_1 = require("../db/oracle.js");
const activeStatus = 'ACTIVE';
const usedStatus = 'USED';
const lockedStatus = 'LOCKED';
class OtpRepository {
    async createOtpRequest(input) {
        await (0, oracle_js_1.withOracleConnection)(async (connection) => {
            await connection.execute(`INSERT INTO OTP_REQUEST (
           REQUEST_ID,
           EMAIL,
           EMAIL_TOKEN,
           OTP_HASH,
           STATUS,
           ATTEMPT_COUNT,
           MAX_ATTEMPT,
           EXPIRED_AT
         ) VALUES (
           :requestId,
           :email,
           :emailToken,
           :otpHash,
           :status,
           0,
           :maxAttempt,
           :expiresAt
         )`, {
                requestId: input.requestId,
                email: input.email,
                emailToken: input.emailToken,
                otpHash: input.otpHash,
                status: activeStatus,
                maxAttempt: input.maxAttempt,
                expiresAt: input.expiresAt
            }, { autoCommit: true });
        });
    }
    async verifyOtp(requestId, otpHash) {
        return (0, oracle_js_1.withOracleConnection)(async (connection) => {
            const verified = await this.markOtpUsedAtomicallyOnConnection(connection, requestId, otpHash);
            if (verified) {
                return {
                    success: true,
                    status: usedStatus,
                    message: 'OTP verified successfully'
                };
            }
            await this.incrementFailedAttemptOnConnection(connection, requestId);
            await this.lockIfMaxAttemptsReachedOnConnection(connection, requestId);
            const status = await this.getRequestStatusOnConnection(connection, requestId);
            if (!status) {
                return {
                    success: false,
                    message: 'OTP request not found'
                };
            }
            return {
                success: false,
                status: status.EXPIRED === 1 && status.STATUS === activeStatus ? 'EXPIRED' : status.STATUS,
                attemptCount: status.ATTEMPT_COUNT,
                maxAttempt: status.MAX_ATTEMPT,
                message: this.failureMessageFor(status)
            };
        });
    }
    async markOtpUsedAtomically(requestId, otpHash) {
        return (0, oracle_js_1.withOracleConnection)(async (connection) => {
            return this.markOtpUsedAtomicallyOnConnection(connection, requestId, otpHash);
        });
    }
    async incrementFailedAttempt(requestId) {
        return (0, oracle_js_1.withOracleConnection)(async (connection) => {
            return this.incrementFailedAttemptOnConnection(connection, requestId);
        });
    }
    async lockIfMaxAttemptsReached(requestId) {
        return (0, oracle_js_1.withOracleConnection)(async (connection) => {
            return this.lockIfMaxAttemptsReachedOnConnection(connection, requestId);
        });
    }
    async getRequestStatus(requestId) {
        return (0, oracle_js_1.withOracleConnection)(async (connection) => {
            return this.getRequestStatusOnConnection(connection, requestId);
        });
    }
    async markOtpUsedAtomicallyOnConnection(connection, requestId, otpHash) {
        const result = await connection.execute(`UPDATE OTP_REQUEST
         SET
           STATUS = 'USED',
           USED_AT = SYSTIMESTAMP,
           UPDATED_AT = SYSTIMESTAMP
         WHERE REQUEST_ID = :requestId
           AND OTP_HASH = :otpHash
           AND STATUS = 'ACTIVE'
           AND EXPIRED_AT > SYSTIMESTAMP
           AND ATTEMPT_COUNT < MAX_ATTEMPT`, { requestId, otpHash }, { autoCommit: true });
        return result.rowsAffected === 1;
    }
    async incrementFailedAttemptOnConnection(connection, requestId) {
        const result = await connection.execute(`UPDATE OTP_REQUEST
         SET
           ATTEMPT_COUNT = ATTEMPT_COUNT + 1,
           UPDATED_AT = SYSTIMESTAMP
         WHERE REQUEST_ID = :requestId
           AND STATUS = 'ACTIVE'
           AND EXPIRED_AT > SYSTIMESTAMP
           AND ATTEMPT_COUNT < MAX_ATTEMPT`, { requestId }, { autoCommit: true });
        return result.rowsAffected ?? 0;
    }
    async lockIfMaxAttemptsReachedOnConnection(connection, requestId) {
        const result = await connection.execute(`UPDATE OTP_REQUEST
         SET
           STATUS = 'LOCKED',
           UPDATED_AT = SYSTIMESTAMP
         WHERE REQUEST_ID = :requestId
           AND ATTEMPT_COUNT >= MAX_ATTEMPT
           AND STATUS = 'ACTIVE'`, { requestId }, { autoCommit: true });
        return result.rowsAffected ?? 0;
    }
    async getRequestStatusOnConnection(connection, requestId) {
        const result = await connection.execute(`SELECT
           STATUS,
           ATTEMPT_COUNT,
           MAX_ATTEMPT,
           CASE WHEN EXPIRED_AT <= SYSTIMESTAMP THEN 1 ELSE 0 END AS EXPIRED
         FROM OTP_REQUEST
         WHERE REQUEST_ID = :requestId`, { requestId }, { outFormat: oracle_js_1.oracledb.OUT_FORMAT_OBJECT });
        return result.rows?.[0];
    }
    failureMessageFor(status) {
        if (status.STATUS === lockedStatus) {
            return 'OTP request is locked';
        }
        if (status.STATUS === usedStatus) {
            return 'OTP was already used';
        }
        if (status.STATUS === 'REVOKED') {
            return 'OTP request was revoked';
        }
        if (status.EXPIRED === 1) {
            return 'OTP is expired';
        }
        return 'Invalid, expired, or already used OTP';
    }
}
exports.OtpRepository = OtpRepository;
exports.otpRepository = new OtpRepository();
