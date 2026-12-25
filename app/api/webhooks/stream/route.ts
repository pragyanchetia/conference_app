import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getRequestId, logger } from "@/lib/logger";
import { getStreamServerClient } from "@/lib/stream-server";

export const dynamic = "force-dynamic";

function extractCallId(payload: Record<string, any>): string | null {
  if (typeof payload?.call?.id === "string" && payload.call.id) {
    return payload.call.id;
  }
  const cid = typeof payload?.call_cid === "string" ? payload.call_cid : "";
  if (cid.includes(":")) {
    return cid.split(":")[1] || null;
  }
  return null;
}

/**
 * Verified Stream Video webhook endpoint for MySQL <-> Stream state reconciliation (#2, #6, #38).
 * Handles:
 * - `call.session_started`: promotes `SCHEDULED` -> `LIVE`
 * - `call.ended`: marks `endedAt` and `status = 'ENDED'` if still open in MySQL
 * - `call.session_ended`: closes instant or past-start calls once all participants disconnect
 */
export async function POST(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  const streamClient = getStreamServerClient();
  if (!streamClient) {
    return NextResponse.json(
      { message: "Stream credentials not configured." },
      { status: 503 }
    );
  }

  const signature = request.headers.get("x-signature") || "";
  if (!signature) {
    return NextResponse.json({ message: "Missing webhook signature." }, { status: 401 });
  }

  const rawBody = await request.text();
  let isValid = false;
  try {
    isValid = streamClient.verifyWebhook(rawBody, signature);
  } catch {
    isValid = false;
  }

  if (!isValid) {
    logger.warn("webhook.stream_invalid_signature", { requestId });
    return NextResponse.json({ message: "Invalid webhook signature." }, { status: 401 });
  }

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ message: "Invalid JSON body." }, { status: 400 });
  }

  const eventType = typeof payload?.type === "string" ? payload.type : "";
  const streamCallId = extractCallId(payload);

  if (!eventType || !streamCallId) {
    return NextResponse.json({ received: true });
  }

  try {
    if (eventType === "call.session_started") {
      await db.meeting.updateMany({
        where: { streamCallId, endedAt: null, status: "SCHEDULED" },
        data: { status: "LIVE" },
      });
      logger.info("webhook.call_session_started", { requestId, streamCallId });
    } else if (eventType === "call.ended") {
      const endedAt = payload?.call?.ended_at ? new Date(payload.call.ended_at) : new Date();
      await db.meeting.updateMany({
        where: { streamCallId, endedAt: null },
        data: {
          endedAt: Number.isNaN(endedAt.getTime()) ? new Date() : endedAt,
          status: "ENDED",
        },
      });
      logger.info("webhook.call_ended_reconciled", { requestId, streamCallId });
    } else if (eventType === "call.session_ended") {
      const meeting = await db.meeting.findUnique({
        where: { streamCallId },
        select: { id: true, startsAt: true, endedAt: true, status: true },
      });

      // Only auto-close when the call had already gone live or passed its scheduled start time,
      // so pre-start mic/camera checks never prematurely close a future scheduled meeting.
      if (
        meeting &&
        !meeting.endedAt &&
        (meeting.status === "LIVE" || meeting.startsAt.getTime() <= Date.now())
      ) {
        await db.meeting.updateMany({
          where: { id: meeting.id, endedAt: null },
          data: { endedAt: new Date(), status: "ENDED" },
        });
        await streamClient.video
          .call("default", streamCallId)
          .endCall()
          .catch(() => undefined);
        logger.info("webhook.empty_session_auto_closed", {
          requestId,
          meetingId: meeting.id,
          streamCallId,
        });
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    logger.error(
      "webhook.stream_processing_failed",
      { requestId, streamCallId, operation: eventType },
      error
    );
    return NextResponse.json({ message: "Webhook processing error." }, { status: 500 });
  }
}
