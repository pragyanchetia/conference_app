import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { compare } from "bcryptjs";
import { db } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { authConfig } from "./auth.config";

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = String(credentials?.email ?? "").trim().toLowerCase();
        const password = String(credentials?.password ?? "");
        if (!email || !password) return null;
        if (Buffer.byteLength(password, "utf8") > 72) return null;

        const rate = checkRateLimit(`login:${email}`, 10, 15 * 60 * 1000);
        if (!rate.allowed) return null;

        const user = await db.user.findUnique({ where: { email } });
        if (!user?.password || !(await compare(password, user.password))) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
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

      // Require verified Google email to block unverified alias hijacking
      const emailVerified = (profile as { email_verified?: boolean } | undefined)?.email_verified;
      if (emailVerified === false) return false;

      const email = user.email.trim().toLowerCase();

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
        await db.user.update({
          where: { id: existingAccount.userId },
          data: {
            name: existingAccount.user.name || user.name || undefined,
            image: user.image ?? existingAccount.user.image ?? undefined,
            emailVerified: existingAccount.user.emailVerified ?? new Date(),
          },
        });
        user.id = existingAccount.userId;
        return true;
      }

      // 2. Check if an account with this email already exists
      const existingUser = await db.user.findUnique({ where: { email } });

      if (existingUser) {
        // Prevent pre-account takeover: if an unverified password account was pre-registered,
        // clear the unverified password upon verified Google ownership claim so a squatter loses backdoor access.
        const shouldClearUnverifiedPassword = Boolean(existingUser.password && !existingUser.emailVerified);

        await db.$transaction([
          db.user.update({
            where: { id: existingUser.id },
            data: {
              name: existingUser.name || user.name || email.split("@")[0],
              image: user.image ?? existingUser.image ?? undefined,
              emailVerified: new Date(),
              ...(shouldClearUnverifiedPassword ? { password: null } : {}),
            },
          }),
          db.account.create({
            data: {
              userId: existingUser.id,
              type: account.type,
              provider: account.provider,
              providerAccountId: account.providerAccountId,
              refresh_token: account.refresh_token ?? null,
              access_token: account.access_token ?? null,
              expires_at: account.expires_at ?? null,
              token_type: account.token_type ?? null,
              scope: account.scope ?? null,
              id_token: account.id_token ?? null,
              session_state: account.session_state ? String(account.session_state) : null,
            },
          }),
        ]);
        user.id = existingUser.id;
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
              refresh_token: account.refresh_token ?? null,
              access_token: account.access_token ?? null,
              expires_at: account.expires_at ?? null,
              token_type: account.token_type ?? null,
              scope: account.scope ?? null,
              id_token: account.id_token ?? null,
              session_state: account.session_state ? String(account.session_state) : null,
            },
          },
        },
      });
      user.id = created.id;
      return true;
    },
    async jwt({ token, user }) {
      if (user?.id) {
        token.sub = user.id;
      } else if (user?.email && !token.sub) {
        const dbUser = await db.user.findUnique({
          where: { email: user.email.trim().toLowerCase() },
          select: { id: true },
        });
        if (dbUser) token.sub = dbUser.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        (session.user as typeof session.user & { id: string }).id = token.sub;
      }
      return session;
    },
  },
});
