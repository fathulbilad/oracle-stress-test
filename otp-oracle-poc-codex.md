# OTP Verification POC — Node.js TypeScript + Oracle + OpenResty

## Goal

Build a simple local OTP verification proof of concept.

The architecture should be:

```text
Client / Browser
    ↓
OpenResty
    ↓
Node.js TypeScript API
    ↓
Oracle Database
```

For the first implementation, make the Node.js API work directly with Oracle first:

```text
Client / Browser
    ↓
Node.js TypeScript API
    ↓
Oracle Database
```

After the API is working, add OpenResty as the reverse proxy in front of Node.js.

---

## Important Rule

Do **not** build this architecture:

```text
Node.js
    ↓
OpenResty
    ↓
Oracle
```

OpenResty should not sit between Node.js and Oracle.

Use OpenResty only as the front gate for:

- Reverse proxy
- Rate limiting
- Timeout control
- Request body limit
- Security headers
- Basic routing

Node.js should own all OTP business logic.

Oracle should be the source of truth.

---

## OTP Flow

The flow should be:

```text
1. User receives token from email.
2. User opens link with token.
3. Backend verifies token.
4. Backend generates OTP.
5. Backend stores OTP hash in Oracle.
6. User inputs OTP.
7. Backend verifies OTP.
8. Oracle marks OTP as USED atomically.
```

Example URL from email:

```text
https://localhost/otp?token=<email_token>
```

---

## API Endpoints

### 1. Verify Email Token and Generate OTP

```http
POST /api/otp/request
```

Request body:

```json
{
  "token": "email-token-from-url"
}
```

Responsibilities:

- Validate the email token.
- Check token is not expired.
- Check token is not already used or revoked.
- Generate a 6-digit OTP.
- Hash the OTP before saving.
- Save OTP request to Oracle.
- Return masked destination email.
- For local testing only, return the OTP in the response.

Response for local testing:

```json
{
  "success": true,
  "requestId": "uuid",
  "maskedEmail": "n***l@example.com",
  "otpForLocalTest": "123456"
}
```

In real production, do not return the OTP in the response.

---

### 2. Verify OTP

```http
POST /api/otp/verify
```

Request body:

```json
{
  "requestId": "uuid",
  "otp": "123456"
}
```

Responsibilities:

- Hash the submitted OTP.
- Verify it against Oracle.
- Check status is ACTIVE.
- Check OTP is not expired.
- Mark OTP as USED.
- Return success or failure.

Response:

```json
{
  "success": true,
  "message": "OTP verified successfully"
}
```

---

## Database Design

Use a simple Oracle table.

### Table: OTP_REQUEST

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
```

Indexes:

```sql
CREATE INDEX IDX_OTP_EMAIL_TOKEN ON OTP_REQUEST (EMAIL_TOKEN);
CREATE INDEX IDX_OTP_STATUS_EXPIRED ON OTP_REQUEST (STATUS, EXPIRED_AT);
CREATE INDEX IDX_OTP_EMAIL_CREATED ON OTP_REQUEST (EMAIL, CREATED_AT);
```

---

## Critical OTP Verification Rule

Avoid this pattern:

```text
SELECT OTP
then
UPDATE OTP
```

That can create a race condition.

Use one atomic update instead:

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

Then check affected rows:

```text
rowsAffected = 1 → OTP valid
rowsAffected = 0 → wrong OTP, expired OTP, or already used OTP
```

---

## Failed Attempt Handling

When OTP is wrong, increment attempt count:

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

If attempts reach max attempt, mark it as locked or expired.

```sql
UPDATE OTP_REQUEST
SET
    STATUS = 'LOCKED',
    UPDATED_AT = SYSTIMESTAMP
WHERE REQUEST_ID = :requestId
  AND ATTEMPT_COUNT >= MAX_ATTEMPT
  AND STATUS = 'ACTIVE'
```

---

## Status Values

Use simple status values:

```text
ACTIVE
USED
EXPIRED
LOCKED
REVOKED
```

Meaning:

| Status | Meaning |
|---|---|
| ACTIVE | OTP is valid and can still be used |
| USED | OTP was successfully verified |
| EXPIRED | OTP is expired |
| LOCKED | Too many wrong attempts |
| REVOKED | Token or OTP was manually invalidated |

---

## Node.js TypeScript Requirements

Use:

- Node.js
- TypeScript
- Express or Hono
- oracledb package
- dotenv
- crypto from Node.js standard library
- zod for request validation

Suggested packages:

```bash
npm install express oracledb dotenv zod
npm install -D typescript tsx @types/node @types/express
```

---

## Project Structure

```text
otp-oracle-poc/
├── src/
│   ├── app.ts
│   ├── server.ts
│   ├── config/
│   │   └── env.ts
│   ├── db/
│   │   └── oracle.ts
│   ├── otp/
│   │   ├── otp.routes.ts
│   │   ├── otp.service.ts
│   │   ├── otp.repository.ts
│   │   └── otp.utils.ts
│   └── middleware/
│       ├── error.middleware.ts
│       └── rate-limit.middleware.ts
├── sql/
│   └── 001_create_otp_request.sql
├── openresty/
│   └── nginx.conf
├── .env.example
├── package.json
└── tsconfig.json
```

---

## Environment Variables

Create `.env.example`:

```env
PORT=3000

ORACLE_USER=your_user
ORACLE_PASSWORD=your_password
ORACLE_CONNECT_STRING=localhost:1521/XEPDB1

OTP_EXPIRE_SECONDS=300
OTP_MAX_ATTEMPT=5
OTP_SECRET=change-this-secret
```

---

## Oracle Connection Pool

Use Oracle connection pooling.

Do not create a new Oracle connection manually for every request.

Example target pool:

```text
poolMin = 1
poolMax = 10
poolIncrement = 1
```

For local testing, this is enough.

---

## OTP Hashing

Do not save raw OTP in Oracle.

Use HMAC SHA-256:

```text
otp_hash = HMAC_SHA256(otp + requestId, OTP_SECRET)
```

Reason:

- OTP is not stored in plain text.
- Same OTP will not always produce the same hash if requestId is included.
- Safer if database content is leaked.

---

## Rate Limiting

Because Redis is not available, use simple in-memory rate limiting for local POC.

Limit:

```text
POST /api/otp/request
- Max 5 requests per email per 5 minutes

POST /api/otp/verify
- Max 5 attempts per requestId
```

Important note:

In-memory rate limit is okay for local testing.

For multi-node production, in-memory rate limit is not enough because each Node.js process has its own memory.

Since Redis is not allowed, production rate limiting should be handled by:

- OpenResty rate limiting
- Oracle attempt count
- Oracle status locking

---

## OpenResty Role

OpenResty should be added after Node.js API works.

OpenResty responsibilities:

```text
Client
  ↓
OpenResty
  ↓
Node.js API
```

OpenResty should handle:

- Reverse proxy to Node.js
- Basic per-IP rate limiting
- Timeout
- Request body limit
- Security headers

Example `openresty/nginx.conf`:

```nginx
worker_processes  1;

events {
    worker_connections 1024;
}

http {
    limit_req_zone $binary_remote_addr zone=otp_limit:10m rate=10r/s;

    server {
        listen 8080;

        client_max_body_size 1m;

        location /api/ {
            limit_req zone=otp_limit burst=20 nodelay;

            proxy_pass http://127.0.0.1:3000;
            proxy_http_version 1.1;

            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;

            proxy_connect_timeout 5s;
            proxy_send_timeout 10s;
            proxy_read_timeout 10s;
        }
    }
}
```

---

## Local Test Plan

### 1. Start Node.js API

```bash
npm run dev
```

### 2. Request OTP

```bash
curl -X POST http://localhost:3000/api/otp/request \
  -H "Content-Type: application/json" \
  -d '{"token":"dummy-email-token"}'
```

Expected:

```json
{
  "success": true,
  "requestId": "uuid",
  "maskedEmail": "n***l@example.com",
  "otpForLocalTest": "123456"
}
```

### 3. Verify OTP

```bash
curl -X POST http://localhost:3000/api/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"requestId":"uuid-from-step-2","otp":"123456"}'
```

Expected:

```json
{
  "success": true,
  "message": "OTP verified successfully"
}
```

### 4. Verify Same OTP Again

Run the same verify request again.

Expected:

```json
{
  "success": false,
  "message": "Invalid, expired, or already used OTP"
}
```

This proves the OTP is one-time-use only.

---

## Load Test Target

For local test:

```text
20 requests/second
2 API calls per user
= around 40 API operations/second
```

Expected result:

Oracle should be okay if:

- Queries are indexed.
- Oracle connection pool is used.
- OTP verification uses atomic update.
- Email sending is not blocking the request.

---

## Codex Task

Please implement this POC.

Main requirements:

1. Create Node.js TypeScript API.
2. Connect directly to Oracle using `oracledb`.
3. Create OTP request endpoint.
4. Create OTP verify endpoint.
5. Use Oracle table `OTP_REQUEST`.
6. Store only OTP hash, not raw OTP.
7. Use atomic update for OTP verification.
8. Add attempt count handling.
9. Add basic in-memory rate limiting for local testing.
10. Add OpenResty config as optional reverse proxy.
11. Add curl examples in README.
12. Keep the code simple and readable.

Do not over-engineer.

No Redis.

No microservices.

No Oracle RAC.

No OpenResty between Node.js and Oracle.

The final architecture is:

```text
Client
  ↓
OpenResty
  ↓
Node.js TypeScript API
  ↓
Oracle
```

The first local implementation can be:

```text
Client
  ↓
Node.js TypeScript API
  ↓
Oracle
```
