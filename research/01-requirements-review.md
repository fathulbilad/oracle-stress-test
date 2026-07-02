# OTP POC 01 — Requirements and Architecture Review

## Source documents

- `AGENTS.md`
- `otp-oracle-poc-codex.md`

## Required architecture

The final architecture must be:

```text
Client / Browser
    ↓
OpenResty
    ↓
Node.js TypeScript API
    ↓
Oracle Database
```

The first local implementation should be simpler:

```text
Client / Browser
    ↓
Node.js TypeScript API
    ↓
Oracle Database
```

OpenResty is added only after the Node.js API works directly with Oracle.

## Explicit non-goals

Do not build this flow:

```text
Node.js
    ↓
OpenResty
    ↓
Oracle Database
```

OpenResty must not sit between Node.js and Oracle. It is a front gate and reverse proxy only.

Also do not add:

- Redis
- Microservices
- Oracle RAC
- Raw OTP storage

## Component responsibilities

### Client / Browser

- Opens the OTP link from email.
- Sends the email token to the backend.
- Submits the OTP entered by the user.

### OpenResty

OpenResty is not part of the first local implementation. In the final architecture it should sit in front of Node.js and provide:

- Reverse proxy to the Node.js API.
- Basic per-IP rate limiting.
- Timeout control.
- Request body size limit.
- Security headers.
- Basic routing.

It must not own OTP business logic and must not connect to Oracle for OTP verification.

### Node.js TypeScript API

Node.js owns OTP business logic:

- Validate email tokens.
- Generate 6-digit OTP values.
- Hash OTP values before saving.
- Store and verify OTP records through Oracle.
- Enforce request validation.
- Manage local in-memory rate limiting for the POC.
- Return local-only `otpForLocalTest` during development.

Suggested stack from the spec:

- Node.js
- TypeScript
- Express or Hono
- `oracledb`
- `dotenv`
- Node.js `crypto`
- `zod`

### Oracle Database

Oracle is the source of truth for OTP state. It stores OTP request records, including:

- `REQUEST_ID`
- `EMAIL`
- `EMAIL_TOKEN`
- `OTP_HASH`
- `STATUS`
- `ATTEMPT_COUNT`
- `MAX_ATTEMPT`
- `EXPIRED_AT`
- `USED_AT`
- `CREATED_AT`
- `UPDATED_AT`

Oracle should enforce correctness through indexed lookups and atomic updates.

## OTP flow

Required flow:

1. User receives token from email.
2. User opens link with token.
3. Backend verifies token.
4. Backend generates OTP.
5. Backend stores OTP hash in Oracle.
6. User inputs OTP.
7. Backend verifies OTP.
8. Oracle marks OTP as `USED` atomically.

The local POC may return the generated OTP in the response for testing only. Production must not return the OTP.

## API requirements

### `POST /api/otp/request`

Input:

```json
{
  "token": "email-token-from-url"
}
```

Responsibilities:

- Validate the email token.
- Check that the token is not expired.
- Check that the token is not already used or revoked.
- Generate a 6-digit OTP.
- Hash the OTP before saving.
- Save the OTP request to Oracle.
- Return a masked destination email.
- Return `otpForLocalTest` only for local testing.

### `POST /api/otp/verify`

Input:

```json
{
  "requestId": "uuid",
  "otp": "123456"
}
```

Responsibilities:

- Hash the submitted OTP.
- Verify it against Oracle.
- Require status `ACTIVE`.
- Require `EXPIRED_AT > SYSTIMESTAMP`.
- Require `ATTEMPT_COUNT < MAX_ATTEMPT`.
- Mark the OTP as `USED` on success.
- Return success or failure.

## OTP hashing requirement

Do not store raw OTP values in Oracle.

Use HMAC SHA-256:

```text
otp_hash = HMAC_SHA256(otp + requestId, OTP_SECRET)
```

Including `requestId` prevents the same OTP value from producing the same stored hash across requests.

## Atomic verification requirement

The implementation must avoid this race-prone pattern:

```text
SELECT OTP
then
UPDATE OTP
```

The verification path must use a single atomic update similar to:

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

Interpretation:

- `rowsAffected = 1`: OTP is valid and has now been consumed.
- `rowsAffected = 0`: OTP is wrong, expired, locked, revoked, already used, or over the attempt limit.

This makes one-time-use behavior reliable under concurrent requests.

## Failed attempt handling

When the OTP is wrong, increment `ATTEMPT_COUNT` only while the request is still active, unexpired, and below the maximum attempt count.

When attempts reach the maximum, mark the request as `LOCKED`.

Recommended statuses:

| Status | Meaning |
|---|---|
| `ACTIVE` | OTP is valid and can still be used |
| `USED` | OTP was successfully verified |
| `EXPIRED` | OTP is expired |
| `LOCKED` | Too many wrong attempts |
| `REVOKED` | Token or OTP was manually invalidated |

## Database and indexing notes

Required table: `OTP_REQUEST`.

Indexes from the spec:

```sql
CREATE INDEX IDX_OTP_EMAIL_TOKEN ON OTP_REQUEST (EMAIL_TOKEN);
CREATE INDEX IDX_OTP_STATUS_EXPIRED ON OTP_REQUEST (STATUS, EXPIRED_AT);
CREATE INDEX IDX_OTP_EMAIL_CREATED ON OTP_REQUEST (EMAIL, CREATED_AT);
```

These indexes support token lookup, status/expiry cleanup or filtering, and email-based request throttling/history.

## Oracle connection pool requirement

Use Oracle connection pooling. Do not create a new Oracle connection for every request.

Local target pool from the spec:

```text
poolMin = 1
poolMax = 10
poolIncrement = 1
```

This is expected to be enough for the local POC and the stated target load if queries are indexed and verification remains atomic.

## Rate limiting requirement

Redis is not allowed.

For local POC:

- Use simple in-memory rate limiting for `POST /api/otp/request`.
- Limit request creation to about 5 requests per email per 5 minutes.
- Use Oracle `ATTEMPT_COUNT`, `MAX_ATTEMPT`, and `LOCKED` status for OTP verification attempts.

For production-like deployment without Redis:

- Use OpenResty for front-gate rate limiting.
- Use Oracle attempt count and status locking as the source-of-truth enforcement.

## Load target review

The target in the spec is:

```text
20 users/second
2 API calls per user
≈ 40 API operations/second
```

Expected success conditions:

- Oracle queries are indexed.
- Oracle connection pooling is used.
- OTP verification is a single atomic update.
- Email sending does not block the request path.

For the POC, this is a modest load target. The main risk is not raw throughput; it is correctness under concurrent OTP verification attempts. The atomic update rule is therefore the most important implementation constraint.

## Implementation sequence recommendation

1. Build the Node.js TypeScript API directly against Oracle.
2. Add the `OTP_REQUEST` table and indexes.
3. Implement OTP request creation with HMAC SHA-256 hashing.
4. Implement OTP verification with atomic `UPDATE ... WHERE ...` and `rowsAffected` checking.
5. Implement failed attempt increment and locking.
6. Add local in-memory rate limiting.
7. Add curl examples and local test instructions.
8. Add OpenResty as a front reverse proxy only after the direct Node.js-to-Oracle path works.

## Review conclusions

- Oracle must remain the source of truth for OTP state.
- Node.js must own OTP business logic.
- OpenResty must only be a front gate and reverse proxy.
- The first local milestone should not include OpenResty unless the API already works directly with Oracle.
- The implementation must not store raw OTP values.
- HMAC SHA-256 using `otp + requestId` and `OTP_SECRET` is required.
- Atomic OTP verification is required to prevent race conditions.
- The 20 req/s user target, roughly 40 API operations/sec, is feasible for a simple local POC if the database access pattern follows the spec.
