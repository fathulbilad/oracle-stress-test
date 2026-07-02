# OTP rate limiting notes

This POC uses small in-memory rate limit buckets in the Node.js API for local testing only.

Implemented local limits:

- `POST /api/otp/request`: max 5 accepted requests per normalized email token shape per 5 minutes.
- `POST /api/otp/verify`: max 5 accepted verification calls per `requestId` per 5 minutes.

The limiter state lives inside a single Node.js process. It is reset on restart and is not shared across processes or hosts, so it is not sufficient for multi-node production deployments.

Production guidance:

- Do not add Redis for this POC.
- Put coarse edge request limiting in OpenResty as the front gate/reverse proxy.
- Keep OTP business rules in the Node.js API.
- Keep Oracle as the source of truth for verification attempt enforcement through `ATTEMPT_COUNT`, `MAX_ATTEMPT`, and `LOCKED` status.
