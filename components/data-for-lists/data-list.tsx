import { ReactNode } from "react";

export type userType = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type roomType = {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string | null;
  admin: string | null;
  memberCount?: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type meetingRecordType = {
  id: string;
  streamCallId: string;
  roomId: string;
  createdById: string | null;
  title: string;
  description: string | null;
  startsAt: string;
  endedAt: string | null;
  isPersonal: boolean;
};

export interface HomeCardProps {
  className?: string;
  img: string;
  title: string;
  description: string;
  disabled?: boolean;
  handleClick?: () => void;
}

export interface MeetingCardProps {
  title: string;
  date: string;
  icon: string;
  subtitle?: string;
  isPreviousMeeting?: boolean;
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
}
