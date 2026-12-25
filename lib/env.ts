import { z } from "zod";

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 characters"),
  NEXT_PUBLIC_STREAM_API_KEY: z.string().min(1).optional(),
  STREAM_SECRET_KEY: z.string().min(1).optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().url().optional().or(z.literal("")),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cachedEnv: ServerEnv | null = null;

/**
 * Validates required server environment variables lazily at runtime while
 * allowing `next build` static analysis and unit tests to run cleanly.
 */
export function getServerEnv(): ServerEnv {
  if (cachedEnv) return cachedEnv;

  const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";
  const isTest = process.env.NODE_ENV === "test";

  const parsed = serverEnvSchema.safeParse({
    NODE_ENV: process.env.NODE_ENV,
    DATABASE_URL:
      process.env.DATABASE_URL ||
      (isBuildPhase || isTest ? "mysql://placeholder:placeholder@localhost:3306/confo" : ""),
    AUTH_SECRET:
      process.env.AUTH_SECRET ||
      process.env.NEXTAUTH_SECRET ||
      (isBuildPhase || isTest ? "build-or-test-placeholder-secret-key" : ""),
    NEXT_PUBLIC_STREAM_API_KEY: process.env.NEXT_PUBLIC_STREAM_API_KEY || undefined,
    STREAM_SECRET_KEY: process.env.STREAM_SECRET_KEY || undefined,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || undefined,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || undefined,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL || undefined,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN || undefined,
  });

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`[ENV_VALIDATION_FAILED] Invalid server configuration: ${issues}`);
  }

  cachedEnv = parsed.data;
  return cachedEnv;
}
