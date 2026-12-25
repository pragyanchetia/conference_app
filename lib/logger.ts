export type LogLevel = "info" | "warn" | "error";

export interface LogContext {
  requestId?: string;
  userId?: string;
  roomId?: string;
  meetingId?: string;
  streamCallId?: string;
  operation?: string;
  statusCode?: number;
  durationMs?: number;
  [key: string]: unknown;
}

const SENSITIVE_KEYS = /password|secret|token|authorization|cookie|invitecode/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 3 || value == null) return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      code: (value as Error & { code?: unknown }).code,
      status: (value as Error & { status?: unknown }).status,
    };
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? "[REDACTED]" : sanitizeValue(v, depth + 1);
    }
    return out;
  }
  return value;
}

function emit(level: LogLevel, event: string, context: LogContext = {}, error?: unknown) {
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    event,
    ...(sanitizeValue(context) as Record<string, unknown>),
  };

  if (error !== undefined) {
    entry.error = sanitizeValue(error);
  }

  const serialized = JSON.stringify(entry);
  if (level === "error") {
    console.error(serialized);
  } else if (level === "warn") {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

export function getRequestId(headers?: Headers): string {
  const incoming = headers?.get("x-request-id")?.trim();
  if (incoming && incoming.length <= 128) return incoming;
  return crypto.randomUUID();
}

export const logger = {
  info: (event: string, context?: LogContext) => emit("info", event, context),
  warn: (event: string, context?: LogContext, error?: unknown) => emit("warn", event, context, error),
  error: (event: string, context?: LogContext, error?: unknown) =>
    emit("error", event, context, error),
};
