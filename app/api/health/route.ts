import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { getStreamServerClient } from "@/lib/stream-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  let databaseStatus: "ok" | "unreachable" = "ok";
  let dbLatencyMs = 0;

  try {
    const dbStart = Date.now();
    await db.$queryRaw`SELECT 1`;
    dbLatencyMs = Date.now() - dbStart;
  } catch (error) {
    databaseStatus = "unreachable";
    logger.error("healthcheck.database_unreachable", { operation: "HEALTH_GET" }, error);
  }

  const streamConfigured = Boolean(getStreamServerClient());
  const rateLimitBackend =
    process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
      ? "upstash-redis"
      : "in-memory";

  const overallStatus =
    databaseStatus !== "ok"
      ? "unhealthy"
      : streamConfigured
      ? "healthy"
      : "degraded";

  const httpStatus = databaseStatus === "ok" ? 200 : 503;

  return NextResponse.json(
    {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      durationMs: Date.now() - startedAt,
      dependencies: {
        database: {
          status: databaseStatus,
          latencyMs: databaseStatus === "ok" ? dbLatencyMs : null,
        },
        streamVideo: {
          status: streamConfigured ? "configured" : "missing_credentials",
        },
        rateLimiter: {
          backend: rateLimitBackend,
        },
      },
    },
    {
      status: httpStatus,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    }
  );
}
