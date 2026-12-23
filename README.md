# Confo — Virtual Video Conference Rooms

Confo is a full-stack team video-conferencing application built with **Next.js 14 (App Router)**, **Auth.js / NextAuth v5**, **Prisma ORM**, **MySQL**, and **Stream Video**. Teams can create persistent rooms, invite members via rotatable admin invite codes, schedule or launch instant video calls visible to all room members, use an always-on room lounge, and review call recordings.

## Setup & Local Development

1. **Prerequisites**: Install Node.js (LTS 18.18+ or 20+) and a running MySQL 8+ instance.
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Configure `.env`**:
   - `DATABASE_URL`: MySQL connection string (`mysql://USER:PASSWORD@HOST:PORT/DB_NAME`)
   - `AUTH_SECRET`: Long random secret (`openssl rand -base64 32`)
   - `AUTH_TRUST_HOST`: `true` for local/reverse-proxy deployments
   - `NEXT_PUBLIC_STREAM_API_KEY` and `STREAM_SECRET_KEY`: GetStream Video API credentials (`STREAM_SECRET_KEY` remains strictly server-side)
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` *(optional)*: Enables Google OAuth sign-in when both are configured
4. **Generate Prisma Client & Apply Migrations**:
   ```bash
   npx prisma generate
   npx prisma migrate deploy
   ```
5. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

## Security & Architecture Highlights

- **Authentication & OAuth Safety**: Email/password accounts use 12-round `bcryptjs` hashes with UTF-8 72-byte validation and IP/account rate limiting. Google OAuth links identities through an explicit `Account` table, verifies `email_verified`, and prevents pre-account takeover squatting.
- **Edge Session Middleware**: Uses NextAuth v5 native Edge `authConfig` (`middleware.ts`) so HTTP dev and HTTPS `__Secure-` production cookies behave identically without redirect loops.
- **Server-Side Room & Call Isolation**:
  - `/user/[...id]` enforces server-side user ownership.
  - `/room/[id]/*` verifies room membership on the server in `RoomLayout`, protecting all sub-routes (`upcoming`, `previous`, `recordings`, `personal-meet`, and `meeting/[meetid]`).
  - Room `inviteCode` values are visible **only to the room admin**, can be manually rotated at any time, and automatically rotate whenever a member is removed. Non-admin members can leave rooms voluntarily.
  - Meetings are persisted in MySQL (`Meeting`) and synced with Stream Video room members on the server (`/api/meeting`) so all room members see scheduled and past calls without N+1 Stream `queryRecordings` rate-limit spikes.

## Useful Commands

```bash
npm run dev
npm run lint
npm run build
npx prisma validate
npx prisma migrate status
```
