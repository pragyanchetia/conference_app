import { Prisma } from "@prisma/client";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { compare } from "bcryptjs";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { authConfig } from "./auth.config";

type SessionUserWithMeta = {
  id?: string;
  sessionVersion?: number;
};

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;
        if (Buffer.byteLength(password, "utf8") > 72) return null;

        const ip = getClientIp(request?.headers);
        const [ipRate, pairRate] = await Promise.all([
          checkRateLimit(`login-ip:${ip}`, 30, 15 * 60 * 1000),
          checkRateLimit(`login:${ip}:${email}`, 10, 15 * 60 * 1000),
        ]);
        if (!ipRate.allowed || !pairRate.allowed) {
          logger.warn("auth.login_rate_limited", { operation: "authorize" });
          return null;
        }

        const user = await db.user.findUnique({ where: { email } });
        if (!user?.password || !(await compare(password, user.password))) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          }),
        ]
      : []),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async signIn({ user, account, profile }) {
      if (account?.provider !== "google") return true;
      if (!user.email || !account.providerAccountId) return false;

      // Fail closed unless Google explicitly confirms the email address is verified (#22)
      const emailVerified = (profile as { email_verified?: unknown } | undefined)?.email_verified;
      if (emailVerified !== true) {
        logger.warn("auth.oauth_unverified_email_rejected", { operation: "google_signIn" });
        return false;
      }

      const email = user.email.trim().toLowerCase();

      try {
        // 1. Check if this Google account is already linked
        const existingAccount = await db.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            },
          },
          include: { user: true },
        });

        if (existingAccount) {
          const updated = await db.user.update({
            where: { id: existingAccount.userId },
            data: {
              name: existingAccount.user.name || user.name || undefined,
              image: user.image ?? existingAccount.user.image ?? undefined,
              emailVerified: existingAccount.user.emailVerified ?? new Date(),
            },
            select: { id: true, sessionVersion: true },
          });
          user.id = updated.id;
          (user as SessionUserWithMeta).sessionVersion = updated.sessionVersion;
          return true;
        }

        // 2. Check if an account with this email already exists
        const existingUser = await db.user.findUnique({ where: { email } });

        if (existingUser) {
          // Prevent pre-account takeover: clear unverified password AND bump sessionVersion
          // so any pre-existing squatter JWT session is immediately invalidated.
          const shouldClearUnverifiedPassword = Boolean(
            existingUser.password && !existingUser.emailVerified
          );

          const [updatedUser] = await db.$transaction([
            db.user.update({
              where: { id: existingUser.id },
              data: {
                name: existingUser.name || user.name || email.split("@")[0],
                image: user.image ?? existingUser.image ?? undefined,
                emailVerified: new Date(),
                ...(shouldClearUnverifiedPassword
                  ? { password: null, sessionVersion: { increment: 1 } }
                  : {}),
              },
              select: { id: true, sessionVersion: true },
            }),
            db.account.create({
              data: {
                userId: existingUser.id,
                type: account.type,
                provider: account.provider,
                providerAccountId: account.providerAccountId,
                // Omit unused OAuth tokens at rest to minimize credential exposure
                refresh_token: null,
                access_token: null,
                expires_at: account.expires_at ?? null,
                token_type: account.token_type ?? null,
                scope: account.scope ?? null,
                id_token: null,
                session_state: null,
              },
            }),
          ]);
          user.id = updatedUser.id;
          (user as SessionUserWithMeta).sessionVersion = updatedUser.sessionVersion;
          return true;
        }

        // 3. Brand-new Google user
        const created = await db.user.create({
          data: {
            email,
            name: user.name ?? email.split("@")[0],
            image: user.image ?? null,
            emailVerified: new Date(),
            accounts: {
              create: {
                type: account.type,
                provider: account.provider,
                providerAccountId: account.providerAccountId,
                refresh_token: null,
                access_token: null,
                expires_at: account.expires_at ?? null,
                token_type: account.token_type ?? null,
                scope: account.scope ?? null,
                id_token: null,
                session_state: null,
              },
            },
          },
          select: { id: true, sessionVersion: true },
        });
        user.id = created.id;
        (user as SessionUserWithMeta).sessionVersion = created.sessionVersion;
        return true;
      } catch (error) {
        // Recover cleanly from concurrent OAuth callback race conditions
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          const fallbackUser = await db.user.findUnique({
            where: { email },
            select: { id: true, sessionVersion: true },
          });
          if (fallbackUser) {
            user.id = fallbackUser.id;
            (user as SessionUserWithMeta).sessionVersion = fallbackUser.sessionVersion;
            return true;
          }
        }
        logger.error("auth.oauth_signin_failed", { operation: "google_signIn" }, error);
        return false;
      }
    },
    async jwt({ token, user }) {
      const metaUser = user as (typeof user & SessionUserWithMeta) | undefined;
      if (metaUser?.id) {
        token.sub = metaUser.id;
        if (typeof metaUser.sessionVersion === "number") {
          token.sessionVersion = metaUser.sessionVersion;
        }
      } else if (user?.email && !token.sub) {
        const dbUser = await db.user.findUnique({
          where: { email: user.email.trim().toLowerCase() },
          select: { id: true, sessionVersion: true },
        });
        if (dbUser) {
          token.sub = dbUser.id;
          token.sessionVersion = dbUser.sessionVersion;
        }
      }
      if (typeof token.sessionVersion !== "number") {
        token.sessionVersion = 1;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        const target = session.user as typeof session.user & {
          id: string;
          sessionVersion: number;
        };
        target.id = token.sub;
        target.sessionVersion =
          typeof token.sessionVersion === "number" ? token.sessionVersion : 1;
      }
      return session;
    },
  },
});
