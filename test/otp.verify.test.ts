import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createOtpRouter } from '../src/otp/otp.routes.js';
import { OtpService } from '../src/otp/otp.service.js';
import { hashOtp } from '../src/otp/otp.utils.js';

const testSecret = 'change-this-secret';

const requestJson = async (app: express.Express, body: unknown) => {
  const server = http.createServer(app);

  await new Promise<void>((resolve) => server.listen(0, resolve));

  try {
    const address = server.address();
    assert(address && typeof address === 'object');

    const response = await fetch(`http://127.0.0.1:${address.port}/api/otp/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const responseBody = await response.json();

    return {
      status: response.status,
      body: responseBody
    };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
};

test('OtpService.verifyOtp hashes the submitted OTP before calling the repository', async () => {
  const calls: Array<{ requestId: string; otpHash: string }> = [];
  const service = new OtpService(
    {
      createOtpRequest: async () => {},
      verifyOtp: async (requestId, otpHash) => {
        calls.push({ requestId, otpHash });
        return { success: true, status: 'USED', message: 'OTP verified successfully' };
      }
    },
    {
      expireSeconds: 300,
      maxAttempt: 5,
      otpSecret: testSecret,
      localTestMode: true,
      resolveEmailToken: () => ({ email: 'noreply@example.com' })
    }
  );

  const result = await service.verifyOtp('request-123', '123456');

  assert.equal(result.success, true);
  assert.deepEqual(calls, [
    {
      requestId: 'request-123',
      otpHash: hashOtp('123456', 'request-123', testSecret)
    }
  ]);
});

test('POST /api/otp/verify returns success when Oracle update succeeds', async () => {
  const app = express();

  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async () => ({
        success: true,
        requestId: 'request-123',
        maskedEmail: 'n*****y@example.com'
      }),
      verifyOtp: async () => ({ success: true, message: 'OTP verified successfully' })
    })
  );

  const response = await requestJson(app, { requestId: 'request-123', otp: '123456' });

  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    success: true,
    message: 'OTP verified successfully'
  });
});

test('POST /api/otp/verify returns a generic failure response when verification fails', async () => {
  const app = express();

  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async () => ({
        success: true,
        requestId: 'request-123',
        maskedEmail: 'n*****y@example.com'
      }),
      verifyOtp: async () => ({
        success: false,
        message: 'Invalid, expired, or already used OTP'
      })
    })
  );

  const response = await requestJson(app, { requestId: 'request-123', otp: '000000' });

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, {
    success: false,
    message: 'Invalid, expired, or already used OTP'
  });
});

test('POST /api/otp/verify rejects invalid request bodies before calling service', async () => {
  let called = false;
  const app = express();

  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async () => ({
        success: true,
        requestId: 'request-123',
        maskedEmail: 'n*****y@example.com'
      }),
      verifyOtp: async () => {
        called = true;
        return { success: true, message: 'OTP verified successfully' };
      }
    })
  );

  const response = await requestJson(app, { requestId: '', otp: '123' });

  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
  assert.equal(called, false);
});

test('POST /api/otp/verify rejects extra fields before calling service', async () => {
  let called = false;
  const app = express();

  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async () => ({
        success: true,
        requestId: 'request-123',
        maskedEmail: 'n*****y@example.com'
      }),
      verifyOtp: async () => {
        called = true;
        return { success: true, message: 'OTP verified successfully' };
      }
    })
  );

  const response = await requestJson(app, {
    requestId: 'request-123',
    otp: '123456',
    token: 'dummy-email-token'
  });

  assert.equal(response.status, 400);
  assert.deepEqual(response.body, {
    success: false,
    message: 'Invalid request body'
  });
  assert.equal(called, false);
});

test('POST /api/otp/verify rate limits by requestId', async () => {
  let calls = 0;
  const app = express();

  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async () => ({
        success: true,
        requestId: 'request-123',
        maskedEmail: 'n*****y@example.com'
      }),
      verifyOtp: async () => {
        calls += 1;
        return {
          success: false,
          message: 'Invalid, expired, or already used OTP'
        };
      }
    })
  );

  for (let i = 0; i < 5; i += 1) {
    const response = await requestJson(app, { requestId: 'request-123', otp: '000000' });
    assert.equal(response.status, 401);
  }

  const limitedResponse = await requestJson(app, { requestId: 'request-123', otp: '111111' });

  assert.equal(limitedResponse.status, 429);
  assert.deepEqual(limitedResponse.body, {
    success: false,
    message: 'Too many requests'
  });
  assert.equal(calls, 5);
});
