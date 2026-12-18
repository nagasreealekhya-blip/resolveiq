# ADR 0003: httpOnly cookie auth with rotating hashed refresh tokens

- Status: Accepted
- Date: 2026-12-18

## Context
The web client is same-origin to the API. Storing JWTs in `localStorage` exposes them to XSS, and
a long-lived access token cannot be revoked.

## Decision
- Access JWT (15m default) and refresh token in `httpOnly`, `SameSite=Lax` cookies (`Secure` in
  production; refresh cookie path-limited to `/api/v1/auth`).
- Refresh tokens are 48 random bytes, stored **hashed** (SHA-256) with expiry, rotated on every
  use via an atomic conditional claim. Presenting an already-revoked token revokes the whole
  family (theft detection).
- Password resets revoke every live session.

## Consequences
- JavaScript cannot read the tokens, and rotation limits replay windows.
- Mutating requests additionally check the `Origin` header against `WEB_ORIGIN` (defense in depth
  on top of SameSite).
- Non-browser clients can use `Authorization: Bearer`.
