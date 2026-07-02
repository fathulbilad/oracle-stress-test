# OTP Oracle POC Implementation Plan

## Goal

Build a simple local OTP verification proof of concept using this first milestone architecture:

```text
Client / Browser
    ↓
Node.js TypeScript API
    ↓
Oracle Database
```

After the direct Node.js-to-Oracle API works, add OpenResty only as a front gate and reverse proxy:

```text
Client / Browser
    ↓
OpenResty
    ↓
Node.js TypeScript API
    ↓
Oracle Database
```

OpenResty must not sit between Node.js and Oracle. Node.js owns OTP business logic, and Oracle is the source of truth for OTP state.

## Ground rules

- Keep the implementation simple and readable.
- Do not add Redis, microservices, Oracle RAC, or a separate OTP service.
- Do not store raw OTP values in Oracle.
- Hash OTP values with HMAC SHA-256 using `otp + requestId` and `OTP_SECRET`.
- Use Oracle connection pooling.
- Verify OTPs with one atomic `UPDATE ... WHERE ...` statement and `rowsAffected` checking.
- Avoid any `SELECT OTP then UPDATE OTP` verification flow.
- Use OpenResty only after the direct Node.js API path is working.

## Target project structure

```text
.
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── config/
│   │   └── env.ts
│   ├── db/
│   │   └── oracle.ts
│   ├── middleware/
│   │   ├── error.middleware.ts
│   │   └── rate-limit.middleware.ts
│   └── otp/
│       ├── otp.repository.ts
│       ├── otp.routes.ts
│       ├── otp.service.ts
│       └── otp.utils.ts
├── sql/
│   └── 001_create_otp_request.sql
├── openresty/
│   └── nginx.conf
├── docs/
│   └── implementation-plan.md
├── .env.example
├── package.json
├── README.md
└── tsconfig.json
```

## Implementation steps

### Step 1: Project scaffold

Create the Node.js TypeScript scaffold before adding business logic.

Files to create or update:

- `package.json`
- `tsconfig.json`
- `src/app.ts`
- `src/server.ts`
- `src/middleware/error.middleware.ts`

Actions:

1. Initialize package metadata and scripts.
2. Install runtime dependencies: `express`, `oracledb`, `dotenv`, and `zod`.
3. Install development dependencies: `typescript`, `tsx`, `@types/node`, and `@types/express`.
4. Configure `tsconfig.json` for a simple Node.js TypeScript API.
5. Create an Express app in `src/app.ts`.
6. Create a server entry point in `src/server.ts` that starts the app on `PORT`.
7. Add a small central error middleware that returns JSON errors.

Expected scripts:

```json
{
  "dev": "tsx src/server.ts",
  "build": "tsc --noEmit",
  "start": "node dist/server.js"
}
```

Validation:

```bash
npm run build
npm run dev
```

Then confirm a basic health or 404 response is returned from the local server.

### Step 2: Oracle schema

Create the Oracle table and indexes exactly once, before wiring repository code.

Files to create:

- `sql/001_create_otp_request.sql`

Schema:

```sql
CREATE TABLE OTP_REQUEST (
    REQUEST_ID      VARCHAR2(64) PRIMARY KEY,
    EMAIL           VARCHAR2(255) NOT NULL,
    EMAIL_TOKEN     VARCHAR2(512) NOT NULL,
    OTP_HASH        VARCHAR2(512) NOT NULL,
    STATUS          VARCHAR2(20) DEFAULT 'ACTIVE' NOT NULL,
    ATTEMPT_COUNT   NUMBER DEFAULT 0 NOT NULL,
    MAX_ATTEMPT     NUMBER DEFAULT 5 NOT NULL,
    EXPIRED_AT      TIMESTAMP NOT NULL,
    USED_AT         TIMESTAMP NULL,
    CREATED_AT      TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL,
    UPDATED_AT      TIMESTAMP DEFAULT SYSTIMESTAMP NOT NULL
);

CREATE INDEX IDX_OTP_EMAIL_TOKEN ON OTP_REQUEST (EMAIL_TOKEN);
CREATE INDEX IDX_OTP_STATUS_EXPIRED ON OTP_REQUEST (STATUS, EXPIRED_AT);
CREATE INDEX IDX_OTP_EMAIL_CREATED ON OTP_REQUEST (EMAIL, CREATED_AT);
```

Actions:

1. Add the table and indexes from the specification.
2. Keep status values simple: `ACTIVE`, `USED`, `EXPIRED`, `LOCKED`, and `REVOKED`.
3. Do not add extra tables unless a later task explicitly requires them.

Validation:

Run the SQL against the local Oracle database and confirm the table and indexes exist.

### Step 3: Environment configuration

Add typed environment loading before opening database connections.

Files to create:

- `.env.example`
- `src/config/env.ts`

Environment variables:

```env
PORT=3000

ORACLE_USER=your_user
ORACLE_PASSWORD=your_password
ORACLE_CONNECT_STRING=localhost:1521/XEPDB1

OTP_EXPIRE_SECONDS=300
OTP_MAX_ATTEMPT=5
OTP_SECRET=change-this-secret
```

Actions:

1. Load `.env` with `dotenv`.
2. Validate required values with `zod`.
3. Parse numeric values for `PORT`, `OTP_EXPIRE_SECONDS`, and `OTP_MAX_ATTEMPT`.
4. Fail fast on missing or invalid configuration.
5. Keep `.env.example` free of real secrets.

Validation:

```bash
cp .env.example .env
npm run build
```

The build should pass, and runtime should fail clearly if required local Oracle credentials are still placeholders.

### Step 4: Oracle connection pool

Create one shared Oracle pool for the API process.

Files to create:

- `src/db/oracle.ts`

Actions:

1. Import `oracledb` and validated env config.
2. Create an `initOraclePool()` function with:
   - `poolMin = 1`
   - `poolMax = 10`
   - `poolIncrement = 1`
3. Create a `getOracleConnection()` helper that returns a pooled connection.
4. Create a `closeOraclePool()` helper for graceful shutdown.
5. Ensure every repository method closes connections in `finally` blocks.
6. Initialize the pool during server startup before accepting requests.

Validation:

```bash
npm run build
npm run dev
```

With valid Oracle credentials, the server should start after the pool initializes. With invalid credentials, startup should fail with a clear database connection error.

### Step 5: OTP utilities

Build isolated helpers before implementing routes.

Files to create:

- `src/otp/otp.utils.ts`

Actions:

1. Add `generateOtp()` to return a 6-digit numeric string.
2. Add `hashOtp(otp, requestId)` using HMAC SHA-256 and `OTP_SECRET`.
3. Hash the input as `otp + requestId`.
4. Add `maskEmail(email)` for local test responses.
5. Add `createRequestId()` using `crypto.randomUUID()`.
6. Do not log or persist raw OTP values except the local-only response field described by the spec.

Validation:

Add lightweight tests if a test framework is introduced later, or at minimum run `npm run build` and manually inspect that helper functions are pure and do not touch Oracle.

### Step 6: OTP repository

Put all SQL in a repository so the service layer stays simple.

Files to create:

- `src/otp/otp.repository.ts`

Repository methods:

1. `createOtpRequest(record)` inserts a new `OTP_REQUEST` row.
2. `markOtpUsedAtomically(requestId, otpHash)` performs the atomic verification update.
3. `incrementAttemptCount(requestId)` increments attempts only for active, unexpired, under-limit requests.
4. `lockIfMaxAttemptsReached(requestId)` marks an active request as `LOCKED` when attempts are exhausted.
5. `countRecentRequestsForEmail(email, since)` supports local request throttling if the rate limiter uses Oracle history.

Required atomic success update:

```sql
UPDATE OTP_REQUEST
SET
    STATUS = 'USED',
    USED_AT = SYSTIMESTAMP,
    UPDATED_AT = SYSTIMESTAMP
WHERE REQUEST_ID = :requestId
  AND OTP_HASH = :otpHash
  AND STATUS = 'ACTIVE'
  AND EXPIRED_AT > SYSTIMESTAMP
  AND ATTEMPT_COUNT < MAX_ATTEMPT
```

Required failed-attempt update:

```sql
UPDATE OTP_REQUEST
SET
    ATTEMPT_COUNT = ATTEMPT_COUNT + 1,
    UPDATED_AT = SYSTIMESTAMP
WHERE REQUEST_ID = :requestId
  AND STATUS = 'ACTIVE'
  AND EXPIRED_AT > SYSTIMESTAMP
  AND ATTEMPT_COUNT < MAX_ATTEMPT
```

Required locking update:

```sql
UPDATE OTP_REQUEST
SET
    STATUS = 'LOCKED',
    UPDATED_AT = SYSTIMESTAMP
WHERE REQUEST_ID = :requestId
  AND ATTEMPT_COUNT >= MAX_ATTEMPT
  AND STATUS = 'ACTIVE'
```

Actions:

1. Use bind variables for every SQL statement.
2. Commit write operations explicitly.
3. Return `rowsAffected` from update methods.
4. Never query `OTP_HASH` and compare it in application code.

Validation:

```bash
npm run build
```

If Oracle integration tests are added later, verify that two concurrent correct OTP submissions can only produce one success.

### Step 7: Request endpoint

Implement `POST /api/otp/request` after utilities and repository code exist.

Files to create or update:

- `src/otp/otp.routes.ts`
- `src/otp/otp.service.ts`
- `src/app.ts`

Request body:

```json
{
  "token": "email-token-from-url"
}
```

Actions:

1. Validate input with `zod`.
2. Add a simple local email-token validation stub for the POC.
3. The stub should reject missing, expired, used, or revoked tokens when those states are represented locally.
4. Resolve a destination email from the token stub.
5. Generate `requestId` and a 6-digit OTP.
6. Hash the OTP before saving.
7. Insert the OTP request row in Oracle with status `ACTIVE`, configured max attempts, and expiration timestamp.
8. Return:
   - `success: true`
   - `requestId`
   - `maskedEmail`
   - `otpForLocalTest`
9. Clearly comment that `otpForLocalTest` is local POC behavior only and must be removed for production.

Response shape for local testing:

```json
{
  "success": true,
  "requestId": "uuid",
  "maskedEmail": "n***l@example.com",
  "otpForLocalTest": "123456"
}
```

Validation:

```bash
curl -X POST http://localhost:3000/api/otp/request \
  -H "Content-Type: application/json" \
  -d '{"token":"dummy-email-token"}'
```

Confirm that Oracle stores an `OTP_HASH`, not the raw OTP.

### Step 8: Verify endpoint

Implement `POST /api/otp/verify` using the atomic repository update.

Files to create or update:

- `src/otp/otp.routes.ts`
- `src/otp/otp.service.ts`
- `src/otp/otp.repository.ts`

Request body:

```json
{
  "requestId": "uuid",
  "otp": "123456"
}
```

Actions:

1. Validate `requestId` and `otp` with `zod`.
2. Hash the submitted OTP using the same `hashOtp(otp, requestId)` helper.
3. Call `markOtpUsedAtomically(requestId, otpHash)`.
4. If `rowsAffected === 1`, return success.
5. If `rowsAffected === 0`, treat it as invalid, expired, locked, revoked, already used, or over attempt limit.
6. Do not perform a prior `SELECT` to compare OTP values.

Success response:

```json
{
  "success": true,
  "message": "OTP verified successfully"
}
```

Failure response:

```json
{
  "success": false,
  "message": "Invalid, expired, or already used OTP"
}
```

Validation:

```bash
curl -X POST http://localhost:3000/api/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"requestId":"uuid-from-request-step","otp":"123456"}'
```

Then repeat the same verification request. The second request must fail, proving one-time use.

### Step 9: Attempt handling

Add wrong-OTP attempt counting and locking around the verify flow.

Files to update:

- `src/otp/otp.service.ts`
- `src/otp/otp.repository.ts`

Actions:

1. Try the atomic success update first.
2. If success update affects one row, return success and do not increment attempts.
3. If success update affects zero rows, call `incrementAttemptCount(requestId)`.
4. After incrementing, call `lockIfMaxAttemptsReached(requestId)`.
5. Keep the external failure message generic to avoid leaking whether the OTP is expired, locked, already used, or wrong.
6. Ensure attempts are incremented only while the request is active, unexpired, and below the maximum.

Validation:

1. Request a new OTP.
2. Submit wrong OTP values until the maximum attempt count is reached.
3. Confirm `ATTEMPT_COUNT` increments.
4. Confirm status becomes `LOCKED` after the configured maximum.
5. Confirm the correct OTP no longer works after locking.

### Step 10: Rate limiting

Add simple local POC rate limiting without Redis.

Files to create or update:

- `src/middleware/rate-limit.middleware.ts`
- `src/otp/otp.routes.ts`

Actions:

1. Add in-memory request limiting for `POST /api/otp/request`.
2. Limit by token-derived email, or by token/IP until email is resolved.
3. Use the spec target: max 5 OTP request attempts per email per 5 minutes.
4. Keep verify-attempt enforcement in Oracle through `ATTEMPT_COUNT`, `MAX_ATTEMPT`, and `LOCKED` status.
5. Add a code comment that in-memory rate limiting is local-only and not sufficient for multi-node production.
6. Do not add Redis.

Validation:

Send more than five request calls for the same local test email inside five minutes and confirm the API returns a rate-limit response.

### Step 11: OpenResty config

Add OpenResty only after the direct API path works.

Files to create:

- `openresty/nginx.conf`

Actions:

1. Configure OpenResty to listen on a local port such as `8080`.
2. Reverse proxy `/api/` to `http://127.0.0.1:3000`.
3. Add basic per-IP `limit_req` protection.
4. Add `client_max_body_size 1m`.
5. Add proxy connect, send, and read timeouts.
6. Forward standard headers: `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`.
7. Add basic security headers if desired, but do not put OTP business logic in OpenResty.
8. Do not configure OpenResty to connect to Oracle.

Validation:

```bash
openresty -p "$PWD/openresty" -c nginx.conf -t
```

Then run the API and confirm the same curl tests work through `http://localhost:8080/api/...`.

### Step 12: README curl tests

Document the local happy path and failure path.

Files to create or update:

- `README.md`

Actions:

1. Document prerequisites: Node.js, npm, local Oracle, Oracle schema, and environment variables.
2. Document package install and build commands.
3. Document how to run the API directly on port `3000`.
4. Add a curl command for `POST /api/otp/request`.
5. Add a curl command for `POST /api/otp/verify`.
6. Add a second verify call showing one-time-use failure.
7. Add wrong-OTP attempts showing eventual lockout.
8. Add optional OpenResty instructions for port `8080` after direct API validation passes.
9. State that `otpForLocalTest` exists only for the local POC.

Minimum direct API test sequence:

```bash
curl -X POST http://localhost:3000/api/otp/request \
  -H "Content-Type: application/json" \
  -d '{"token":"dummy-email-token"}'

curl -X POST http://localhost:3000/api/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"requestId":"uuid-from-step-1","otp":"123456"}'

curl -X POST http://localhost:3000/api/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"requestId":"uuid-from-step-1","otp":"123456"}'
```

Expected result:

- First request creates an OTP and returns a local-only test OTP.
- First verify succeeds.
- Second verify fails because the OTP has already been used.

### Step 13: Review checklist

Before considering the POC complete, review the implementation against this checklist.

Architecture:

- [ ] Direct local path is `Client → Node.js TypeScript API → Oracle`.
- [ ] Final optional path is `Client → OpenResty → Node.js TypeScript API → Oracle`.
- [ ] There is no `Node.js → OpenResty → Oracle` path.
- [ ] OpenResty does not contain OTP business logic.
- [ ] OpenResty does not connect to Oracle.

Security and correctness:

- [ ] Raw OTP values are never stored in Oracle.
- [ ] OTP hashes use HMAC SHA-256.
- [ ] The hash input includes both OTP and request ID.
- [ ] `OTP_SECRET` is required and not hard-coded.
- [ ] The production path would not return `otpForLocalTest`.
- [ ] External failure messages do not reveal whether an OTP was wrong, expired, locked, used, or revoked.

Oracle behavior:

- [ ] Oracle connection pooling is initialized once at server startup.
- [ ] Repository methods use pooled connections.
- [ ] Connections are closed in `finally` blocks.
- [ ] SQL uses bind variables.
- [ ] OTP verification is a single atomic update.
- [ ] The code checks `rowsAffected` to determine success.
- [ ] There is no `SELECT OTP then UPDATE OTP` flow.
- [ ] Attempt count increments only for active, unexpired, under-limit requests.
- [ ] Requests are marked `LOCKED` after max attempts.

Testing and documentation:

- [ ] `npm run build` passes.
- [ ] The Oracle schema can be applied locally.
- [ ] `POST /api/otp/request` returns the expected local test response.
- [ ] `POST /api/otp/verify` succeeds with the correct OTP.
- [ ] Reusing the same OTP fails.
- [ ] Wrong OTP attempts increment attempt count and eventually lock the request.
- [ ] Optional OpenResty proxy curl tests pass after direct API tests pass.
- [ ] README curl examples match the implemented endpoints.

## Suggested implementation order

1. Scaffold TypeScript and Express.
2. Add `.env.example` and typed env loading.
3. Add Oracle schema SQL.
4. Add Oracle pool initialization.
5. Add OTP utilities.
6. Add repository insert and atomic update methods.
7. Add `POST /api/otp/request`.
8. Add `POST /api/otp/verify` happy path.
9. Add failed attempt increment and lockout behavior.
10. Add local in-memory request rate limiting.
11. Add README direct API curl tests.
12. Add OpenResty reverse proxy config and optional proxy curl tests.
13. Run the review checklist.

## Risks and open questions

- Email token validation is a POC stub unless another card defines a real email-token source.
- Returning `otpForLocalTest` is intentionally unsafe outside local testing and must be guarded or removed before production use.
- In-memory rate limiting is process-local and not sufficient for multi-node deployments.
- Oracle timestamp handling should be verified against the local database timezone expectations.
- If concurrent verification tests are added, they should prove that only one request can transition a given OTP from `ACTIVE` to `USED`.
