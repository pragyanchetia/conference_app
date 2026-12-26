import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockCurrentProfile, mockGetStreamServerClient, mockDb } = vi.hoisted(() => ({
  mockCurrentProfile: vi.fn(),
  mockGetStreamServerClient: vi.fn(),
  mockDb: {
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
    room: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    meeting: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    roomInviteAccess: {
      findMany: vi.fn(),
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
    meetingBoard: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    meetingBoardEvent: {
      createMany: vi.fn(),
    },
  },
}));

vi.mock("@/lib/current-profile", () => ({
  currentProfile: () => mockCurrentProfile(),
}));

vi.mock("@/lib/db", () => ({
  db: mockDb,
}));

vi.mock("@/lib/stream-server", () => ({
  getStreamServerClient: () => mockGetStreamServerClient(),
}));

import { GET as getMeetings, PATCH as patchMeeting, POST as postMeeting } from "@/app/api/meeting/route";
import { GET as getMeetingBoard, POST as postMeetingBoard } from "@/app/api/meeting/board/route";
import { DELETE as deleteMember, PATCH as patchMember } from "@/app/api/member/route";
import { PUT as putRoom } from "@/app/api/room/route";
import { POST as postStreamWebhook } from "@/app/api/webhooks/stream/route";
import { GET as getHealth } from "@/app/api/health/route";

function jsonRequest(url: string, method: string, body?: unknown, headers?: Record<string, string>) {
  return new NextRequest(url, {
    method,
    headers: {
      "content-type": "application/json",
      ...(headers ?? {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("API Security, Consistency & Failure Recovery (#1-#5, #18-#25, #38-#41, #43-#49)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests with 401 and non-members with 403 (#18, #19, #48)", async () => {
    mockCurrentProfile.mockResolvedValueOnce(null);
    const unauthRes = await getMeetings(
      new NextRequest("http://localhost:3000/api/meeting?roomId=room-1")
    );
    expect(unauthRes.status).toBe(401);

    mockCurrentProfile.mockResolvedValueOnce({ id: "intruder-1", email: "intruder@test.com" });
    mockDb.room.findFirst.mockResolvedValueOnce(null);
    const nonMemberRecordings = await getMeetings(
      new NextRequest("http://localhost:3000/api/meeting?roomId=room-1&scope=recordings")
    );
    expect(nonMemberRecordings.status).toBe(403);
  });

  it("prevents regular participants from ending another host's meeting or rotating invite codes (#20, #21, #48)", async () => {
    mockCurrentProfile.mockResolvedValue({ id: "member-2", email: "m2@test.com" });
    mockDb.room.findFirst.mockResolvedValueOnce({ id: "room-1", admin: "admin-1" });
    mockDb.meeting.findFirst.mockResolvedValueOnce({
      id: "meet-1",
      streamCallId: "call-1",
      roomId: "room-1",
      createdById: "host-1",
      status: "LIVE",
      startsAt: new Date(),
      endedAt: null,
    });

    const endRes = await patchMeeting(
      jsonRequest("http://localhost:3000/api/meeting", "PATCH", {
        roomId: "room-1",
        streamCallId: "call-1",
      })
    );
    expect(endRes.status).toBe(403);

    // Non-admin trying to rotate room invite code
    mockDb.room.findFirst.mockResolvedValueOnce({ id: "room-1", admin: "admin-1" });
    const rotateRes = await putRoom(
      jsonRequest("http://localhost:3000/api/room?update=regenerate-invite", "PUT", {
        id: "room-1",
      })
    );
    expect(rotateRes.status).toBe(403);
  });

  it("deduplicates repeated POST /api/meeting requests via idempotencyKey (#4, #37)", async () => {
    mockCurrentProfile.mockResolvedValue({ id: "user-1", name: "Host", email: "h@test.com" });
    mockDb.room.findFirst.mockResolvedValue({
      id: "room-1",
      name: "Engineering",
      admin: "user-1",
      user: [{ id: "user-1", name: "Host", email: "h@test.com", image: null }],
    });
    const existingMeeting = {
      id: "meet-existing",
      streamCallId: "call-existing",
      roomId: "room-1",
      title: "Standup",
      status: "LIVE",
      startsAt: new Date().toISOString(),
      endedAt: null,
    };
    mockDb.meeting.findUnique.mockResolvedValueOnce(existingMeeting);

    const res = await postMeeting(
      jsonRequest("http://localhost:3000/api/meeting", "POST", {
        roomId: "room-1",
        instant: true,
        description: "Standup",
        idempotencyKey: "idem-uuid-001",
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.deduplicated).toBe(true);
    expect(body.meeting.id).toBe("meet-existing");
    expect(mockDb.meeting.create).not.toHaveBeenCalled();
  });

  it("rolls back the MySQL meeting row if Stream call provisioning fails (#1, #49)", async () => {
    mockCurrentProfile.mockResolvedValue({ id: "user-1", name: "Host", email: "h@test.com" });
    mockDb.room.findFirst.mockResolvedValue({
      id: "room-1",
      name: "Engineering",
      admin: "user-1",
      user: [{ id: "user-1", name: "Host", email: "h@test.com", image: null }],
    });
    mockDb.meeting.findUnique.mockResolvedValueOnce(null);
    mockDb.meeting.create.mockResolvedValueOnce({
      id: "meet-rollback-1",
      streamCallId: "call-rb-1",
      roomId: "room-1",
      title: "Instant Meeting",
    });
    mockDb.meeting.delete.mockResolvedValueOnce({ id: "meet-rollback-1" });

    const mockEndCall = vi.fn().mockResolvedValue({});
    const mockGetOrCreate = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error("Invalid Stream config"), { status: 400 }));

    mockGetStreamServerClient.mockReturnValue({
      upsertUsers: vi.fn().mockResolvedValue({}),
      video: {
        call: () => ({
          getOrCreate: mockGetOrCreate,
          endCall: mockEndCall,
        }),
      },
    });

    const res = await postMeeting(
      jsonRequest("http://localhost:3000/api/meeting", "POST", {
        roomId: "room-1",
        instant: true,
      })
    );

    expect(res.status).toBe(502);
    expect(mockDb.meeting.delete).toHaveBeenCalledWith({ where: { id: "meet-rollback-1" } });
  });

  it("handles simultaneous meeting-end requests atomically (#2, #5, #45)", async () => {
    mockCurrentProfile.mockResolvedValue({ id: "host-1", email: "host@test.com" });
    mockDb.room.findFirst.mockResolvedValue({ id: "room-1", admin: "admin-1" });
    const baseMeeting = {
      id: "meet-1",
      streamCallId: "call-1",
      roomId: "room-1",
      createdById: "host-1",
      status: "LIVE",
      startsAt: new Date(Date.now() - 60_000),
      endedAt: null,
    };
    mockDb.meeting.findFirst.mockResolvedValue(baseMeeting);
    mockDb.meeting.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mockDb.meeting.findUnique.mockResolvedValue({
      ...baseMeeting,
      status: "ENDED",
      endedAt: new Date(),
    });

    const mockEndCall = vi.fn().mockResolvedValue({});
    mockGetStreamServerClient.mockReturnValue({
      video: { call: () => ({ endCall: mockEndCall }) },
    });

    const [resA, resB] = await Promise.all([
      patchMeeting(
        jsonRequest("http://localhost:3000/api/meeting", "PATCH", {
          roomId: "room-1",
          streamCallId: "call-1",
        })
      ),
      patchMeeting(
        jsonRequest("http://localhost:3000/api/meeting", "PATCH", {
          roomId: "room-1",
          streamCallId: "call-1",
        })
      ),
    ]);

    const bodyA = await resA.json();
    const bodyB = await resB.json();

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect([bodyA.alreadyEnded, bodyB.alreadyEnded].sort()).toEqual([false, true]);
  });

  it("blocks kicked members from active live Stream calls and rotates invite code (#3, #25)", async () => {
    mockCurrentProfile.mockResolvedValue({ id: "admin-1", email: "admin@test.com" });
    mockDb.room.findFirst
      .mockResolvedValueOnce({ id: "room-1", admin: "admin-1" })
      .mockResolvedValueOnce({ id: "room-1", admin: "admin-1" });

    mockDb.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        roomInviteAccess: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        room: {
          update: vi.fn().mockResolvedValue({ inviteCode: "rotated-uuid-code" }),
        },
      })
    );

    mockDb.meeting.findMany.mockResolvedValueOnce([{ streamCallId: "active-call-1" }]);
    const mockUpdateMembers = vi.fn().mockResolvedValue({});
    const mockBlockUser = vi.fn().mockResolvedValue({});
    mockGetStreamServerClient.mockReturnValue({
      video: {
        call: () => ({
          updateCallMembers: mockUpdateMembers,
          blockUser: mockBlockUser,
        }),
      },
    });

    const res = await deleteMember(
      new NextRequest("http://localhost:3000/api/member?id=room-1&userId=kicked-user-9", {
        method: "DELETE",
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.inviteCode).toBe("rotated-uuid-code");
    expect(mockUpdateMembers).toHaveBeenCalledWith({ remove_members: ["kicked-user-9"] });
    expect(mockBlockUser).toHaveBeenCalledWith({ user_id: "kicked-user-9" });
  });

  it("transfers room admin ownership atomically (#11, #16, #21)", async () => {
    mockCurrentProfile.mockResolvedValue({ id: "admin-1", email: "admin@test.com" });
    mockDb.room.findFirst
      .mockResolvedValueOnce({ id: "room-1", admin: "admin-1" })
      .mockResolvedValueOnce({ id: "room-1", admin: "admin-1" });

    mockDb.$transaction.mockImplementationOnce(async (cb: any) =>
      cb({
        room: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        roomInviteAccess: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      })
    );
    mockDb.meeting.findMany.mockResolvedValueOnce([]);
    mockGetStreamServerClient.mockReturnValue(null);

    const res = await patchMember(
      jsonRequest("http://localhost:3000/api/member", "PATCH", {
        id: "room-1",
        userId: "member-2",
        action: "transfer-admin",
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.adminId).toBe("member-2");
  });

  it("verifies Stream webhook signatures and reconciles ended call sessions (#2, #6, #38)", async () => {
    const mockVerifyWebhook = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    mockGetStreamServerClient.mockReturnValue({
      verifyWebhook: mockVerifyWebhook,
      video: { call: () => ({ endCall: vi.fn().mockResolvedValue({}) }) },
    });

    // 1. Forged signature -> 401
    const badRes = await postStreamWebhook(
      jsonRequest(
        "http://localhost:3000/api/webhooks/stream",
        "POST",
        { type: "call.ended", call_cid: "default:call-99" },
        { "x-signature": "forged-sig" }
      )
    );
    expect(badRes.status).toBe(401);

    // 2. Valid signature -> reconciles MySQL meeting state
    mockDb.meeting.updateMany.mockResolvedValueOnce({ count: 1 });
    const goodRes = await postStreamWebhook(
      jsonRequest(
        "http://localhost:3000/api/webhooks/stream",
        "POST",
        { type: "call.ended", call_cid: "default:call-99" },
        { "x-signature": "valid-sig" }
      )
    );
    expect(goodRes.status).toBe(200);
    expect(mockDb.meeting.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { streamCallId: "call-99", endedAt: null },
      })
    );
  });

  it("reports database health accurately on GET /api/health (#41)", async () => {
    mockDb.$queryRaw.mockResolvedValueOnce([{ 1: 1 }]);
    mockGetStreamServerClient.mockReturnValueOnce({});
    const okRes = await getHealth();
    expect(okRes.status).toBe(200);
    const okBody = await okRes.json();
    expect(okBody.status).toBe("healthy");

    mockDb.$queryRaw.mockRejectedValueOnce(new Error("DB connection refused"));
    const failRes = await getHealth();
    expect(failRes.status).toBe(503);
    const failBody = await failRes.json();
    expect(failBody.status).toBe("unhealthy");
  });

  it("persists and lists separate Smart Board recordings per meeting for authorized room members", async () => {
    // 1. Rejects non-member access to Smart Board data
    mockCurrentProfile.mockResolvedValueOnce({ id: "outsider-1", email: "out@test.com" });
    mockDb.room.findFirst.mockResolvedValueOnce(null);
    const denied = await getMeetingBoard(
      new NextRequest("http://localhost:3000/api/meeting/board?roomId=room-1&callId=call-1")
    );
    expect(denied.status).toBe(403);

    // 2. Creates Smart Board & timeline events (including SCREEN_FREEZE and POINTER_PASS)
    mockCurrentProfile.mockResolvedValueOnce({
      id: "host-1",
      name: "Pragya",
      email: "host@test.com",
    });
    mockDb.room.findFirst.mockResolvedValueOnce({ id: "room-1" });
    mockDb.meeting.findFirst.mockResolvedValueOnce({
      id: "meet-1",
      startsAt: new Date(Date.now() - 12_000),
    });
    mockDb.meetingBoard.findUnique.mockResolvedValueOnce(null);
    mockDb.meetingBoard.create.mockResolvedValueOnce({
      id: "board-1",
      meetingId: "meet-1",
      durationMs: 9500,
      eventCount: 2,
    });

    const saveRes = await postMeetingBoard(
      jsonRequest("http://localhost:3000/api/meeting/board", "POST", {
        roomId: "room-1",
        streamCallId: "call-1",
        elements: [
          {
            id: "el-freeze-1",
            kind: "frozen-screen",
            x: 100,
            y: 90,
            width: 720,
            height: 420,
            dataUrl: "data:image/webp;base64,UklGR",
            caption: "Shared Screen · Pragya",
            authorId: "host-1",
            authorName: "Pragya",
            createdAt: Date.now(),
          },
        ],
        events: [
          {
            offsetMs: 4200,
            actorId: "host-1",
            actorName: "Pragya",
            eventType: "SCREEN_FREEZE",
            payload: { element: { id: "el-freeze-1", kind: "frozen-screen", slideIndex: 0 } },
          },
          {
            offsetMs: 7100,
            actorId: "host-1",
            actorName: "Pragya",
            eventType: "SLIDE_CHANGE",
            payload: { slideIndex: 1, totalSlides: 2, createdNew: true },
          },
          {
            offsetMs: 9500,
            actorId: "host-1",
            actorName: "Pragya",
            eventType: "POINTER_PASS",
            payload: { pointerHolderId: "member-2", pointerHolderName: "Alex", slideIndex: 1 },
          },
        ],
      })
    );
    const saveBody = await saveRes.json();
    expect(saveRes.status).toBe(200);
    expect(saveBody.ok).toBe(true);
    expect(saveBody.eventCount).toBe(2);

    // 3. Lists Smart Board recordings separately via scope=recordings
    mockCurrentProfile.mockResolvedValueOnce({ id: "host-1", email: "host@test.com" });
    mockDb.room.findFirst.mockResolvedValueOnce({ id: "room-1" });
    mockDb.meetingBoard.findMany.mockResolvedValueOnce([
      {
        id: "board-1",
        meetingId: "meet-1",
        elementsJson: JSON.stringify([{ id: "el-freeze-1", kind: "frozen-screen" }]),
        thumbnailDataUrl: null,
        durationMs: 9500,
        eventCount: 2,
        updatedAt: new Date(),
        meeting: {
          id: "meet-1",
          streamCallId: "call-1",
          title: "Architecture Sync",
          startsAt: new Date(),
          endedAt: new Date(),
        },
      },
    ]);

    const listRes = await getMeetingBoard(
      new NextRequest("http://localhost:3000/api/meeting/board?roomId=room-1&scope=recordings")
    );
    const listBody = await listRes.json();
    expect(listRes.status).toBe(200);
    expect(listBody.boardRecordings).toHaveLength(1);
    expect(listBody.boardRecordings[0].meetingTitle).toBe("Architecture Sync");
    expect(listBody.boardRecordings[0].eventCount).toBe(2);
  });
});
