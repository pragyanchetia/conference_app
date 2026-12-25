import { ReactNode } from "react";
import type { MeetingLifecycleStatus } from "@/lib/meeting-lifecycle";

export type userType = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  hasInviteAccess?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type roomType = {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string | null;
  admin: string | null;
  hasInviteAccess?: boolean;
  memberCount?: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type meetingCreatorType = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
};

export type meetingRecordType = {
  id: string;
  streamCallId: string;
  roomId: string;
  createdById: string | null;
  title: string;
  description: string | null;
  status?: MeetingLifecycleStatus;
  startsAt: string;
  endedAt: string | null;
  createdBy?: meetingCreatorType | null;
  room?: {
    id: string;
    name: string;
  };
};

export type roomRecordingType = {
  meetingId: string;
  streamCallId: string;
  meetingTitle: string;
  filename: string;
  url: string;
  startTime: string | null;
  endTime: string | null;
};

export interface HomeCardProps {
  className?: string;
  img: string;
  title: string;
  description: string;
  disabled?: boolean;
  primary?: boolean;
  handleClick?: () => void;
}

export interface MeetingCardProps {
  title: string;
  date: string;
  icon: string;
  subtitle?: string;
  hostName?: string;
  isPreviousMeeting?: boolean;
  isOngoingMeeting?: boolean;
  canEndMeeting?: boolean;
  isEndingMeeting?: boolean;
  onEndMeeting?: () => void;
  buttonIcon1?: string;
  buttonText?: string;
  handleClick: () => void;
  link: string;
}

export interface MeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  className?: string;
  children?: ReactNode;
  handleClick?: () => void;
  buttonText?: string;
  buttonDisabled?: boolean;
  image?: string;
  buttonIcon?: string;
  hidePrimaryButton?: boolean;
}
