export type StudioStageLayout = "board" | "split" | "grid";

export type SmartBoardTool =
  | "select"
  | "pen"
  | "highlighter"
  | "laser"
  | "text"
  | "sticky"
  | "eraser";

export interface BoardPoint {
  x: number; // Normalized virtual canvas coordinate (0..1600)
  y: number; // Normalized virtual canvas coordinate (0..1000)
}

export interface BoardStrokeElement {
  id: string;
  kind: "stroke";
  strokeStyle: "pen" | "highlighter";
  color: string;
  width: number;
  points: BoardPoint[];
  authorId: string;
  authorName: string;
  createdAt: number;
}

export interface BoardNoteElement {
  id: string;
  kind: "text" | "sticky";
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: string;
  authorId: string;
  authorName: string;
  createdAt: number;
}

export interface BoardImageElement {
  id: string;
  kind: "image" | "frozen-screen";
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  caption?: string;
  authorId: string;
  authorName: string;
  createdAt: number;
}

export type SmartBoardElement =
  | BoardStrokeElement
  | BoardNoteElement
  | BoardImageElement;

export interface LiveScreenCardPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LaserTrailPayload {
  strokeId: string;
  authorId: string;
  authorName: string;
  color: string;
  points: BoardPoint[];
  timestamp: number;
}

export interface HandRaiseEntry {
  userId: string;
  name: string;
  requestedAt: number;
}

export interface PointerFloorState {
  pointerHolderId: string | null;
  pointerHolderName: string | null;
  allowedMicUserIds: string[];
  openFloor: boolean;
  handRaiseQueue: HandRaiseEntry[];
  liveScreenPlacement?: LiveScreenCardPlacement;
  updatedAt: number;
}

export type BoardTimelineEventType =
  | "ELEMENT_ADD"
  | "ELEMENT_UPDATE"
  | "ELEMENT_DELETE"
  | "BOARD_CLEAR"
  | "POINTER_PASS"
  | "SCREEN_FREEZE";

export interface BoardTimelineEventInput {
  offsetMs: number;
  actorId?: string | null;
  actorName?: string | null;
  eventType: BoardTimelineEventType;
  payload: Record<string, unknown>;
}

export interface BoardTimelineEventRecord {
  id: string;
  offsetMs: number;
  actorId: string | null;
  actorName: string | null;
  eventType: BoardTimelineEventType;
  payload: Record<string, unknown>;
  createdAt?: string;
}

export interface MeetingBoardRecordingSummary {
  boardId: string;
  meetingId: string;
  streamCallId: string;
  meetingTitle: string;
  startsAt: string;
  endedAt: string | null;
  durationMs: number;
  eventCount: number;
  elementCount: number;
  thumbnailDataUrl: string | null;
  updatedAt: string;
}

export const BOARD_VIRTUAL_WIDTH = 1600;
export const BOARD_VIRTUAL_HEIGHT = 1000;

export const DEFAULT_LIVE_SCREEN_PLACEMENT: LiveScreenCardPlacement = {
  x: 110,
  y: 90,
  width: 780,
  height: 460,
};
