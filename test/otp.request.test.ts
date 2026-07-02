import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import express from 'express';

process.env.PORT = '3000';
process.env.ORACLE_USER = 'test_user';
process.env.ORACLE_PASSWORD = 'test_password';
process.env.ORACLE_CONNECT_STRING = 'localhost/XEPDB1';
process.env.OTP_EXPIRE_SECONDS = '300';
process.env.OTP_MAX_ATTEMPT = '5';
process.env.OTP_SECRET = 'test-secret-for-otp-hashing';

test('generateOtp returns a zero-padded 6 digit OTP', async () => {
  const { generateOtp } = await import('../src/otp/otp.utils.js');

  for (let i = 0; i < 100; i += 1) {
    assert.match(generateOtp(), /^\d{6}$/);
  }
});

test('hashOtp uses HMAC SHA-256 with otp plus requestId and secret', async () => {
  const { createHmac } = await import('node:crypto');
  const { hashOtp } = await import('../src/otp/otp.utils.js');

  const expected = createHmac('sha256', 'local-secret')
    .update('123456request-1')
    .digest('hex');

  assert.equal(hashOtp('123456', 'request-1', 'local-secret'), expected);
  assert.notEqual(hashOtp('123456', 'request-2', 'local-secret'), expected);
});

test('maskEmail keeps only safe destination details', async () => {
  const { maskEmail } = await import('../src/otp/otp.utils.js');

  assert.equal(maskEmail('noreply@example.com'), 'n*****y@example.com');
  assert.equal(maskEmail('ab@example.com'), 'a*@example.com');
});

test('OtpService creates an OTP request without storing raw OTP', async () => {
  const { createHmac } = await import('node:crypto');
  const { OtpService } = await import('../src/otp/otp.service.js');

  const savedRequests: unknown[] = [];
  const repository = {
    createOtpRequest: async (input: unknown) => {
      savedRequests.push(input);
    }
  };

  const service = new OtpService(repository, {
    expireSeconds: 300,
    maxAttempt: 5,
    otpSecret: 'test-secret-for-otp-hashing',
    localTestMode: true,
    resolveEmailToken: () => ({ email: 'noreply@example.com' })
  });

  const result = await service.requestOtp({ token: 'dummy-email-token' });

  assert.equal(result.success, true);
  assert.match(result.requestId, /^[0-9a-f-]{36}$/i);
  assert.equal(result.maskedEmail, 'n*****y@example.com');
  assert.match(result.otpForLocalTest, /^\d{6}$/);
  assert.equal(savedRequests.length, 1);

  const saved = savedRequests[0] as {
    requestId: string;
    email: string;
    emailToken: string;
    otpHash: string;
    expiresAt: Date;
    maxAttempt: number;
    otp?: string;
  };

  assert.equal(saved.requestId, result.requestId);
  assert.equal(saved.email, 'noreply@example.com');
  assert.equal(saved.emailToken, 'dummy-email-token');
  assert.equal(saved.maxAttempt, 5);
  assert.ok(saved.expiresAt instanceof Date);
  assert.equal(saved.otp, undefined);
  assert.equal(
    saved.otpHash,
    createHmac('sha256', 'test-secret-for-otp-hashing')
      .update(`${result.otpForLocalTest}${result.requestId}`)
      .digest('hex')
  );
});

test('POST /api/otp/request validates the body and returns service response', async () => {
  const { createOtpRouter } = await import('../src/otp/otp.routes.js');

  const calls: unknown[] = [];
  const app = express();
  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async (input: unknown) => {
        calls.push(input);
        return {
          success: true,
          requestId: 'request-1',
          maskedEmail: 'n*****y@example.com',
          otpForLocalTest: '123456'
        };
      }
    })
  );

  const server = await listen(app);
  try {
    const validResponse = await fetch(`${server.url}/api/otp/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'dummy-email-token' })
    });

    assert.equal(validResponse.status, 200);
    assert.deepEqual(await validResponse.json(), {
      success: true,
      requestId: 'request-1',
      maskedEmail: 'n*****y@example.com',
      otpForLocalTest: '123456'
    });
    assert.deepEqual(calls, [{ token: 'dummy-email-token' }]);

    const invalidResponse = await fetch(`${server.url}/api/otp/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: '' })
    });

    assert.equal(invalidResponse.status, 400);
    assert.deepEqual(await invalidResponse.json(), {
      success: false,
      message: 'Invalid request body'
    });
  } finally {
    await server.close();
  }
});

test('POST /api/otp/request rejects extra fields before calling service', async () => {
  const { createOtpRouter } = await import('../src/otp/otp.routes.js');

  let called = false;
  const app = express();
  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async () => {
        called = true;
        return {
          success: true,
          requestId: 'request-1',
          maskedEmail: 'n*****y@example.com'
        };
      },
      verifyOtp: async () => ({ success: true, message: 'OTP verified successfully' })
    })
  );

  const server = await listen(app);
  try {
    const response = await fetch(`${server.url}/api/otp/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'dummy-email-token', otp: '123456' })
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), {
      success: false,
      message: 'Invalid request body'
    });
    assert.equal(called, false);
  } finally {
    await server.close();
  }
});

test('POST /api/otp/request rate limits by normalized email token shape', async () => {
  const { createOtpRouter } = await import('../src/otp/otp.routes.js');

  const calls: unknown[] = [];
  const app = express();
  app.use(express.json());
  app.use(
    '/api/otp',
    createOtpRouter({
      requestOtp: async (input: unknown) => {
        calls.push(input);
        return {
          success: true,
          requestId: `request-${calls.length}`,
          maskedEmail: 'n*****y@example.com'
        };
      },
      verifyOtp: async () => ({ success: true, message: 'OTP verified successfully' })
    })
  );

  const server = await listen(app);
  try {
    for (let i = 0; i < 5; i += 1) {
      const response = await fetch(`${server.url}/api/otp/request`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: '  Dummy-Email-Token  ' })
      });
      assert.equal(response.status, 200);
    }

    const limitedResponse = await fetch(`${server.url}/api/otp/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'dummy-email-token' })
    });

    assert.equal(limitedResponse.status, 429);
    assert.deepEqual(await limitedResponse.json(), {
      success: false,
      message: 'Too many requests'
    });
    assert.equal(calls.length, 5);
  } finally {
    await server.close();
  }
});

async function listen(app: express.Express): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer(app);

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const address = server.address();
  assert.ok(address && typeof address === 'object');

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => closeServer(server)
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}
