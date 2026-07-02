import { oracledb, type OracleConnection, withOracleConnection } from '../db/oracle.js';

export type OtpStatus = 'ACTIVE' | 'USED' | 'EXPIRED' | 'LOCKED' | 'REVOKED';

export type CreateOtpRequestInput = {
  requestId: string;
  email: string;
  emailToken: string;
  otpHash: string;
  expiresAt: Date;
  maxAttempt: number;
};

export type OtpVerificationResult =
  | { success: true; status: 'USED'; message: string }
  | {
      success: false;
      status?: OtpStatus;
      attemptCount?: number;
      maxAttempt?: number;
      message: string;
    };

type OtpRequestStatusRow = {
  STATUS: OtpStatus;
  ATTEMPT_COUNT: number;
  MAX_ATTEMPT: number;
  EXPIRED: number;
};

const activeStatus = 'ACTIVE' satisfies OtpStatus;
const usedStatus = 'USED' satisfies OtpStatus;
const lockedStatus = 'LOCKED' satisfies OtpStatus;

export class OtpRepository {
  async createOtpRequest(input: CreateOtpRequestInput): Promise<void> {
    await withOracleConnection(async (connection) => {
      await connection.execute(
        `INSERT INTO OTP_REQUEST (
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
         )`,
        {
          requestId: input.requestId,
          email: input.email,
          emailToken: input.emailToken,
          otpHash: input.otpHash,
          status: activeStatus,
          maxAttempt: input.maxAttempt,
          expiresAt: input.expiresAt
        },
        { autoCommit: true }
      );
    });
  }

  async verifyOtp(requestId: string, otpHash: string): Promise<OtpVerificationResult> {
    return withOracleConnection(async (connection) => {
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

  async markOtpUsedAtomically(requestId: string, otpHash: string): Promise<boolean> {
    return withOracleConnection(async (connection) => {
      return this.markOtpUsedAtomicallyOnConnection(connection, requestId, otpHash);
    });
  }

  async incrementFailedAttempt(requestId: string): Promise<number> {
    return withOracleConnection(async (connection) => {
      return this.incrementFailedAttemptOnConnection(connection, requestId);
    });
  }

  async lockIfMaxAttemptsReached(requestId: string): Promise<number> {
    return withOracleConnection(async (connection) => {
      return this.lockIfMaxAttemptsReachedOnConnection(connection, requestId);
    });
  }

  async getRequestStatus(requestId: string): Promise<OtpRequestStatusRow | undefined> {
    return withOracleConnection(async (connection) => {
      return this.getRequestStatusOnConnection(connection, requestId);
    });
  }

  private async markOtpUsedAtomicallyOnConnection(
    connection: OracleConnection,
    requestId: string,
    otpHash: string
  ): Promise<boolean> {
    const result = await connection.execute(
      `UPDATE OTP_REQUEST
         SET
           STATUS = 'USED',
           USED_AT = SYSTIMESTAMP,
           UPDATED_AT = SYSTIMESTAMP
         WHERE REQUEST_ID = :requestId
           AND OTP_HASH = :otpHash
           AND STATUS = 'ACTIVE'
           AND EXPIRED_AT > SYSTIMESTAMP
           AND ATTEMPT_COUNT < MAX_ATTEMPT`,
      { requestId, otpHash },
      { autoCommit: true }
    );

    return result.rowsAffected === 1;
  }

  private async incrementFailedAttemptOnConnection(
    connection: OracleConnection,
    requestId: string
  ): Promise<number> {
    const result = await connection.execute(
      `UPDATE OTP_REQUEST
         SET
           ATTEMPT_COUNT = ATTEMPT_COUNT + 1,
           UPDATED_AT = SYSTIMESTAMP
         WHERE REQUEST_ID = :requestId
           AND STATUS = 'ACTIVE'
           AND EXPIRED_AT > SYSTIMESTAMP
           AND ATTEMPT_COUNT < MAX_ATTEMPT`,
      { requestId },
      { autoCommit: true }
    );

    return result.rowsAffected ?? 0;
  }

  private async lockIfMaxAttemptsReachedOnConnection(
    connection: OracleConnection,
    requestId: string
  ): Promise<number> {
    const result = await connection.execute(
      `UPDATE OTP_REQUEST
         SET
           STATUS = 'LOCKED',
           UPDATED_AT = SYSTIMESTAMP
         WHERE REQUEST_ID = :requestId
           AND ATTEMPT_COUNT >= MAX_ATTEMPT
           AND STATUS = 'ACTIVE'`,
      { requestId },
      { autoCommit: true }
    );

    return result.rowsAffected ?? 0;
  }

  private async getRequestStatusOnConnection(
    connection: OracleConnection,
    requestId: string
  ): Promise<OtpRequestStatusRow | undefined> {
    const result = await connection.execute<OtpRequestStatusRow>(
      `SELECT
           STATUS,
           ATTEMPT_COUNT,
           MAX_ATTEMPT,
           CASE WHEN EXPIRED_AT <= SYSTIMESTAMP THEN 1 ELSE 0 END AS EXPIRED
         FROM OTP_REQUEST
         WHERE REQUEST_ID = :requestId`,
      { requestId },
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );

    return result.rows?.[0];
  }

  private failureMessageFor(status: OtpRequestStatusRow): string {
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

export const otpRepository = new OtpRepository();
