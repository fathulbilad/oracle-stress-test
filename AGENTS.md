# AGENTS.md — OTP Oracle POC Kanban Lab

## Purpose

This project is a Hermes Kanban sandbox for implementing the OTP Verification POC from `otp-oracle-poc-codex.md`.

## Ground truth

The main specification is:

- `otp-oracle-poc-codex.md`

Follow that document over any assumptions.

## Architecture rule

Final architecture:

```text
Client
  ↓
OpenResty
  ↓
Node.js TypeScript API
  ↓
Oracle
```

First local implementation:

```text
Client
  ↓
Node.js TypeScript API
  ↓
Oracle
```

Do not build:

```text
Node.js
  ↓
OpenResty
  ↓
Oracle
```

OpenResty is only a front gate/reverse proxy. Node.js owns OTP business logic. Oracle is the source of truth.

## Rules for agents

- Keep the implementation simple.
- No Redis.
- No microservices.
- No Oracle RAC.
- Do not store raw OTP.
- Use HMAC SHA-256 for OTP hash.
- Use Oracle connection pooling.
- Use atomic update for OTP verification.
- Avoid `SELECT OTP then UPDATE OTP` race-condition flow.
- Use markdown notes for research and review.
- Do not delete files unless explicitly asked.

## Preferred output

- Code should be simple and readable.
- Docs should be practical and clear.
- When implementing, make small focused changes per task.
