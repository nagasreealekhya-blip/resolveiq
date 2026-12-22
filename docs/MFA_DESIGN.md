# TOTP MFA Design (Gate D)

Status: **implemented (2026-12-17) for opt-in enrollment, login challenge, recovery codes and step-up;
frontend enrollment/recovery UI included.** Mandatory MFA for privileged accounts is still a documented
future policy, and `MFA_ENABLED` enforcement flag is not implemented (enrollment is opt-in). No account
is locked out during rollout. Implementation notes: secrets are AES-256-GCM encrypted with a dedicated
`MFA_ENCRYPTION_KEY`, recovery codes hang off `UserMfa` (cascade), and the challenge token is a
purpose-scoped JWT rejected by `JwtAuthGuard`. See `docs/history/TRANSFORMATION_PLAN.md` Stages 7–9.

## Goals and non-goals

- Goal: add a second factor for password logins, protect privileged admin actions with step-up auth,
  and keep offline/self-hosted operation (no external identity provider required).
- Non-goal: phishing-resistant authentication. TOTP can be relayed by a real-time phishing proxy;
  WebAuthn/passkeys are the recommended follow-up, not a substitute done here.
- Non-goal: SMS/email OTP (weaker, deliverability-dependent, not implemented).

## Data model (additive migration)

```prisma
model UserMfa {
  id              String   @id @default(uuid())
  userId          String   @unique
  secretCipher    String   // AES-256-GCM ciphertext (base64)
  secretIv        String
  secretTag       String
  keyVersion      Int      @default(1)
  enabledAt       DateTime?
  lastUsedCounter BigInt?  // replay prevention (TOTP time-step)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
  user            User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model RecoveryCode {
  id        String    @id @default(uuid())
  userMfaId String
  codeHash  String    // SHA-256 of a 10-byte random code (high entropy, no KDF needed)
  usedAt    DateTime?
  createdAt DateTime  @default(now())
  userMfa   UserMfa   @relation(fields: [userMfaId], references: [id], onDelete: Cascade)
  @@index([userMfaId, codeHash])
}
```

All fields nullable/new tables: existing accounts are untouched, and no backfill is required.

## 1–4. Enrollment, provisioning, verification, storage

- `POST /auth/mfa/enroll` (authenticated, requires current password re-entry):
  generate 20 random bytes (CSPRNG) → base32 secret; store **encrypted** with AES-256-GCM using a key
  from the deployment secret store (`MFA_ENCRYPTION_KEY`, versioned). Return the `otpauth://` URI once.
- The QR code is rendered **client-side** from the otpauth URI (e.g. an SVG QR component); the secret
  is never sent to a third-party QR/image service.
- `POST /auth/mfa/activate` with a 6-digit code verifies `TOTP(secret, step)` for step ±1 **before**
  setting `enabledAt`. A failed code does not activate. Once active, the secret is never returned.
- Decryption happens only inside `AuthService`; logs and API responses never include the secret.
- `otpauth://totp/ResolveIQ:<email>?secret=...&issuer=ResolveIQ&algorithm=SHA1&digits=6&period=30`
  (SHA-1/6/30 is the interoperable TOTP default).

## 5–7. Recovery codes

- On activation, generate **10** codes from 10 random bytes each (CSPRNG), display once.
- Store only SHA-256 hashes (codes have ~80 bits of entropy, so a KDF adds no real value).
- Consumption is a transaction: `updateMany({ where: { id, usedAt: null }, data: { usedAt: now } })`;
  `count === 0` means already used → reject. Regeneration invalidates all old codes.

## 8. Rate limiting and brute force

- Per-user counter (Redis or the in-memory limiter in single-instance mode): 5 failures / 5 minutes,
  then exponential backoff (up to 1 hour); failures are audited without the attempted code.
- The existing auth rate limiter also applies to the IP. TOTP comparison is constant-time over the
  expected code; responses are generic ("Invalid code") to avoid oracle behavior.
- `lastUsedCounter` rejects replay of an accepted code within its time-step.

## 9. Session revocation

- After enable, disable, recovery-code use, admin reset or password change with MFA: revoke all
  refresh tokens for the user, clear the claims cache, and require a fresh login (or re-issue only
  the current session after re-authentication).
- Password reset while MFA is enabled does **not** bypass the second factor by itself; see §11.

## 10. Step-up authentication

- `POST /auth/step-up` with password + TOTP (or recovery code) sets a short-lived grant
  (5 minutes) stored in the JWT claims (`stepUpAt`) or a server-side grant table.
- A `StepUpGuard` (`@RequireStepUp()`) protects high-impact mutations: role/permission changes,
  user deletion, MFA reset, seed-sensitive admin settings, bulk exports.
- Grants are per-session, expire, and are invalidated by permission changes.

## 11. Lost-device recovery

- Login with a recovery code consumes that code and revokes the rest (forced re-enrollment prompt).
- If all codes are lost: an authenticated admin performs `POST /users/:id/mfa/reset` with
  **step-up**; the action is audited and notifies the target user by email. Self-service email-only
  reset is disabled while MFA is enabled (otherwise email compromise defeats the factor).
- Recovery codes can be regenerated only after a full login (password + MFA).

## 12. Audit events (no secrets, no codes)

`MFA_ENROLLMENT_STARTED`, `MFA_ENABLED`, `MFA_DISABLED`, `MFA_CHALLENGE_FAILED`, `MFA_RECOVERY_USED`,
`MFA_RESET_BY_ADMIN`, `STEP_UP_GRANTED`, `STEP_UP_DENIED`, `RECOVERY_CODES_REGENERATED`.
Metadata: userId, requestId/IP/UA via the existing audit helper, reason for admin resets. Never the
secret, the TOTP code, or a recovery code.

## 13. Backward compatibility and rollout

1. Additive migration + `UserMfa`/`RecoveryCode` tables (no changes to existing rows).
2. Login keeps its current behavior for users without MFA. For enrolled users, a correct password
   returns `{ mfaRequired: true, challengeToken }` instead of session cookies. The challenge token is
   short-lived (5 min), single-use, hashed at rest, and is **not** an authenticated session.
3. Opt-in enrollment in Settings → Security. Later policy (documented, not forced now): privileged
   roles must enroll within a grace period after the feature ships.
4. Feature flag `MFA_ENABLED` (default true for enrollment, false for enforcement) so self-hosted
   deployments can stage the change.

## 14. API and frontend changes

API:
- `POST /auth/mfa/enroll` → `{ otpauthUri }`
- `POST /auth/mfa/activate` `{ code }` → `{ recoveryCodes: string[] }`
- `POST /auth/mfa/verify` `{ challengeToken, code }` (or `recoveryCode`) → sets cookies
- `POST /auth/mfa/disable` `{ password, code }`
- `POST /auth/mfa/recovery-codes/regenerate` `{ password, code }`
- `POST /auth/step-up` `{ password, code }`
- `POST /users/:id/mfa/reset` (admin, step-up required)

Frontend:
- `/settings` security section: enrollment wizard (password → QR → verify → codes), disable, regenerate.
- `/login`: second step when `mfaRequired` (code or recovery code).
- Admin user page: MFA status + reset action with confirmation.
- Recovery-code download/copy screen with an explicit "shown once" warning.

## Threat considerations

| Threat | Mitigation |
|---|---|
| Stolen password | Second factor required; step-up for sensitive actions |
| Stolen TOTP seed (DB leak) | AES-GCM encryption with a separate key; key rotation via `keyVersion` |
| Replay of a code | `lastUsedCounter` + single-use challenge token |
| Brute force | Per-user backoff + IP limiter + constant-time compare |
| Recovery-code theft | Hashed at rest, one-time use, revokes other codes on use |
| Email compromise | No email-only MFA reset |
| Phishing/real-time relay | **Residual risk** — TOTP is not phishing-resistant; WebAuthn is the follow-up |
| Lost device | Recovery codes or admin reset with step-up + audit |

## Remaining blockers

Implementation requires a schema migration, encryption-key management for deployments, and new UI.
External infrastructure (managed KMS/Redis) is not available locally; the design keeps a local
env-key + in-memory fallback for the single-instance appliance, with the same documented limitation
as the rate limiter.
