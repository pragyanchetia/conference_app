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
  x: number; // Normalized virtual slide coordinate (0..1600)
  y: number; // Normalized virtual slide coordinate (0..1000)
}

export interface BoardStrokeElement {
  id: string;
  kind: "stroke";
  slideIndex?: number;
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
  slideIndex?: number;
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
  slideIndex?: number;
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
  slideIndex?: number;
  authorId: string;
  authorName: string;
  color: string;
  cursor: BoardPoint;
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
  activeSlideIndex?: number;
  totalSlides?: number;
  updatedAt: number;
}

export type BoardTimelineEventType =
  | "ELEMENT_ADD"
  | "ELEMENT_UPDATE"
  | "ELEMENT_DELETE"
  | "BOARD_CLEAR"
  | "POINTER_PASS"
  | "SCREEN_FREEZE"
  | "SLIDE_CHANGE";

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
  x: 64,
  y: 44,
  width: 760,
  height: 480,
};
