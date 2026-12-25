# Confo — Virtual Video Conference Rooms

Confo is a full-stack team video-conferencing application built with **Next.js 14 (App Router)**, **Auth.js / NextAuth v5**, **Prisma ORM**, **MySQL**, and **Stream Video**. Teams can create persistent rooms, invite members via rotatable admin invite codes, schedule or launch instant video calls visible to all room members, transfer room ownership, and review call recordings.

## Setup & Local Development

1. **Prerequisites**: Install Node.js (LTS 18.18+ or 20+) and a running MySQL 8+ (or TiDB Serverless) instance.
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Configure `.env`** (copy `.env.example` to `.env`):
   - `DATABASE_URL`: MySQL connection string (`mysql://USER:PASSWORD@HOST:PORT/DB_NAME`)
   - `AUTH_SECRET`: Long random secret (`openssl rand -base64 32`)
   - `AUTH_TRUST_HOST`: `true` for local/reverse-proxy deployments
   - `NEXT_PUBLIC_STREAM_API_KEY` and `STREAM_SECRET_KEY`: GetStream Video API credentials (`STREAM_SECRET_KEY` remains strictly server-side)
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` *(optional)*: Enables Google OAuth sign-in when both are configured
   - `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` *(optional)*: Enables distributed Redis rate limiting across serverless instances (falls back to in-memory buckets locally)
4. **Generate Prisma Client & Apply Migrations**:
   ```bash
   npx prisma generate
   npm run db:migrate
   ```
5. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Reliability, Security & Architecture Highlights

- **MySQL ↔ Stream Lifecycle Consistency**:
  - **DB-First Creation & Idempotency**: `POST /api/meeting` supports client `idempotencyKey` deduplication, writes the authoritative `Meeting` record (`SCHEDULED | LIVE | ENDED | CANCELLED`) first, provisions Stream with bounded exponential backoff (`lib/retry.ts`), and rolls back the DB row if Stream provisioning fails.
  - **Atomic Termination & Webhook Reconciliation**: `PATCH /api/meeting` uses atomic conditional transitions (`endedAt: null`) and retries Stream `endCall()`. `POST /api/webhooks/stream` verifies Stream's HMAC signature to automatically close ended or empty call sessions.
  - **Safe Host Departure & Refresh Recovery**: Browser refreshes (`F5`), lobby exits, and temporary disconnects never destroy active or scheduled calls. Hosts can either leave a call while letting teammates continue or explicitly end the call for everyone.
- **Authentication, Session Revocation & Rate Limiting**:
  - Email/password accounts use 12-round `bcryptjs` hashes with 72-byte UTF-8 validation. Google OAuth fails closed unless `email_verified === true`, omits unused OAuth tokens at rest, and increments `User.sessionVersion` on unverified-account ownership claims to revoke pre-existing JWTs.
  - Stale or revoked session cookies clear cleanly via `/api/auth/clear-session` without redirect loops.
  - Rate limiting (`lib/rate-limit.ts`) supports Upstash Redis REST pipelines with safe proxy IP extraction and covers login, registration, room creation, invite-code joins, meeting creation, and video token minting.
- **Room Isolation & Live Member Revocation**:
  - Removing a member atomically revokes invite-sharing permissions, rotates the room's `inviteCode`, removes them from upcoming calls, and calls Stream `blockUser` on active calls so kicked members disconnect immediately.
  - Room admins can transfer ownership (`PATCH /api/member` with `action: "transfer-admin"`), and call recordings are served through an authorized server endpoint (`GET /api/meeting?scope=recordings`).
- **Coordinated Sync & Production Ops**:
  - Stream WebSockets provide primary live updates, `BroadcastChannel` syncs same-browser tabs, and 60s fallback polling pauses automatically during active calls.
  - Includes startup Zod env validation (`lib/env.ts`), structured JSON logging with secret redaction (`lib/logger.ts`), security headers (`next.config.mjs`), error boundaries (`app/error.tsx`, `app/global-error.tsx`, `app/not-found.tsx`), and `GET /api/health`.

## Useful Commands

```bash
npm run dev          # Start local dev server
npm run db:migrate   # Run Prisma production migrations (decoupled from build)
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm run lint         # Next.js ESLint check
npm test             # Run Vitest unit & API security/consistency tests
npm run test:e2e     # Run Playwright end-to-end browser tests
npm run build        # Production build (prisma generate && next build)
```
