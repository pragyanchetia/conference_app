"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCall, useCallStateHooks } from "@stream-io/video-react-sdk";
import { toast } from "@/components/ui/use-toast";
import type {
  HandRaiseEntry,
  LiveScreenCardPlacement,
  PointerFloorState,
} from "@/types/smart-board";

interface UsePointerFloorControlOptions {
  localUserId?: string;
  localUserName?: string;
  hostUserId?: string | null;
  hostUserName?: string | null;
  isMeetingHost: boolean;
  isRoomAdmin: boolean;
  onPointerChanged?: (holderId: string, holderName: string) => void;
}

function parseCustomFloorState(
  rawCustom: Record<string, unknown> | undefined,
  fallbackHostId?: string | null,
  fallbackHostName?: string | null
): PointerFloorState {
  const raw = rawCustom?.floorState as Partial<PointerFloorState> | undefined;
  const defaultHolderId =
    fallbackHostId ??
    (typeof rawCustom?.createdById === "string" ? rawCustom.createdById : null);
  const defaultHolderName =
    fallbackHostName ??
    (typeof rawCustom?.createdByName === "string" ? rawCustom.createdByName : "Host");

  if (!raw || typeof raw !== "object") {
    return {
      pointerHolderId: defaultHolderId ?? null,
      pointerHolderName: defaultHolderName ?? null,
      allowedMicUserIds: [],
      openFloor: false,
      handRaiseQueue: [],
      updatedAt: 0,
    };
  }

  return {
    pointerHolderId:
      typeof raw.pointerHolderId === "string" && raw.pointerHolderId
        ? raw.pointerHolderId
        : defaultHolderId ?? null,
    pointerHolderName:
      typeof raw.pointerHolderName === "string" && raw.pointerHolderName
        ? raw.pointerHolderName
        : defaultHolderName ?? null,
    allowedMicUserIds: Array.isArray(raw.allowedMicUserIds)
      ? raw.allowedMicUserIds.filter((id): id is string => typeof id === "string")
      : [],
    openFloor: Boolean(raw.openFloor),
    handRaiseQueue: Array.isArray(raw.handRaiseQueue)
      ? raw.handRaiseQueue.filter(
          (item): item is HandRaiseEntry =>
            Boolean(item && typeof item === "object" && typeof item.userId === "string")
        )
      : [],
    liveScreenPlacement: raw.liveScreenPlacement,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

export function usePointerFloorControl({
  localUserId,
  localUserName = "Participant",
  hostUserId,
  hostUserName,
  isMeetingHost,
  isRoomAdmin,
  onPointerChanged,
}: UsePointerFloorControlOptions) {
  const call = useCall();
  const {
    useCallCustomData,
    useParticipants,
    useLocalParticipant,
    useMicrophoneState,
  } = useCallStateHooks();

  const customData = useCallCustomData();
  const participants = useParticipants();
  const localParticipant = useLocalParticipant();
  const { isMute } = useMicrophoneState();

  const effectiveLocalId = localParticipant?.userId || localUserId || "";
  const effectiveLocalName =
    localParticipant?.name || localUserName || "Participant";

  const [floorState, setFloorState] = useState<PointerFloorState>(() =>
    parseCustomFloorState(
      customData as Record<string, unknown> | undefined,
      hostUserId,
      hostUserName
    )
  );

  const floorStateRef = useRef<PointerFloorState>(floorState);
  useEffect(() => {
    floorStateRef.current = floorState;
  }, [floorState]);

  const canOverrideAuthority = Boolean(isMeetingHost || isRoomAdmin);

  // Sync from Stream call custom data whenever a newer snapshot arrives
  useEffect(() => {
    const incoming = parseCustomFloorState(
      customData as Record<string, unknown> | undefined,
      hostUserId,
      hostUserName
    );
    setFloorState((prev) => {
      if (incoming.updatedAt > prev.updatedAt) {
        return incoming;
      }
      if (!prev.pointerHolderId && incoming.pointerHolderId) {
        return { ...prev, ...incoming };
      }
      return prev;
    });
  }, [customData, hostUserId, hostUserName]);

  // Persist to call.update({ custom }) when local user is Host/Admin so late joiners see it
  const persistFloorStateToCallCustom = useCallback(
    async (nextState: PointerFloorState) => {
      if (!call || !canOverrideAuthority) return;
      try {
        const existingCustom =
          (call.state.custom as Record<string, unknown> | undefined) ?? {};
        await call.update({
          custom: {
            ...existingCustom,
            floorState: nextState,
          },
        });
      } catch {
        // Non-fatal: sendCustomEvent already delivered live update
      }
    },
    [call, canOverrideAuthority]
  );

  const broadcastFloorState = useCallback(
    async (nextState: PointerFloorState, actorId?: string) => {
      setFloorState(nextState);
      floorStateRef.current = nextState;

      if (!call) return;
      try {
        await call.sendCustomEvent({
          type: "confo.floor_state",
          floorState: nextState,
          actorId: actorId || effectiveLocalId,
        });
      } catch {
        // Ignore transient signaling error
      }
      void persistFloorStateToCallCustom(nextState);
    },
    [call, effectiveLocalId, persistFloorStateToCallCustom]
  );

  // Subscribe to real-time custom events for floor control & hand-raises
  useEffect(() => {
    if (!call) return;

    const unsub = call.on("custom", (event: any) => {
      const payload = event?.custom;
      if (!payload || typeof payload !== "object") return;

      if (payload.type === "confo.floor_state" && payload.floorState) {
        const incoming = payload.floorState as PointerFloorState;
        if (
          typeof incoming.updatedAt === "number" &&
          incoming.updatedAt >= floorStateRef.current.updatedAt
        ) {
          setFloorState(incoming);
          floorStateRef.current = incoming;
          // If a non-host Pointer holder passed the pointer, Host mirrors it to call.custom for late joiners
          if (canOverrideAuthority && payload.actorId !== effectiveLocalId) {
            void persistFloorStateToCallCustom(incoming);
          }
        }
      } else if (payload.type === "confo.hand_raise_toggle" && payload.userId) {
        const targetId = String(payload.userId);
        const targetName = String(payload.userName || "Participant");
        const raised = Boolean(payload.raised);

        setFloorState((prev) => {
          const filtered = prev.handRaiseQueue.filter((item) => item.userId !== targetId);
          const nextQueue = raised
            ? [...filtered, { userId: targetId, name: targetName, requestedAt: Date.now() }]
            : filtered;
          const nextState: PointerFloorState = {
            ...prev,
            handRaiseQueue: nextQueue,
            updatedAt: Math.max(prev.updatedAt + 1, Date.now()),
          };
          floorStateRef.current = nextState;
          if (canOverrideAuthority) {
            void persistFloorStateToCallCustom(nextState);
          }
          return nextState;
        });
      } else if (payload.type === "confo.request_floor_sync") {
        // Active pointer holder or host replies with authoritative state for newly joined client
        const isCurrentHolder =
          Boolean(effectiveLocalId) &&
          floorStateRef.current.pointerHolderId === effectiveLocalId;
        if (
          (isCurrentHolder || canOverrideAuthority) &&
          payload.requesterId !== effectiveLocalId
        ) {
          void call
            .sendCustomEvent({
              type: "confo.floor_state",
              floorState: floorStateRef.current,
              actorId: effectiveLocalId,
            })
            .catch(() => undefined);
        }
      }
    });

    // Ask peers for latest floor state right after joining
    if (effectiveLocalId) {
      void call
        .sendCustomEvent({
          type: "confo.request_floor_sync",
          requesterId: effectiveLocalId,
        })
        .catch(() => undefined);
    }

    return () => {
      unsub();
    };
  }, [call, canOverrideAuthority, effectiveLocalId, persistFloorStateToCallCustom]);

  // Ensure Host claims initial Pointer if none set yet
  useEffect(() => {
    if (!effectiveLocalId) return;
    if (!floorState.pointerHolderId && isMeetingHost) {
      const seeded: PointerFloorState = {
        ...floorStateRef.current,
        pointerHolderId: effectiveLocalId,
        pointerHolderName: effectiveLocalName,
        updatedAt: Date.now(),
      };
      void broadcastFloorState(seeded, effectiveLocalId);
    }
  }, [
    broadcastFloorState,
    effectiveLocalId,
    effectiveLocalName,
    floorState.pointerHolderId,
    isMeetingHost,
  ]);

  // Disconnect Safety Valve: if current Pointer holder leaves for >4s, return Pointer to Host/Admin
  useEffect(() => {
    if (!canOverrideAuthority || !effectiveLocalId) return;
    const holderId = floorState.pointerHolderId;
    if (!holderId || holderId === effectiveLocalId) return;
    if (participants.length === 0) return;

    const holderStillPresent = participants.some((p) => p.userId === holderId);
    if (holderStillPresent) return;

    const timer = window.setTimeout(() => {
      const latestParticipants = call?.state.participants ?? [];
      const stillMissing = !latestParticipants.some((p) => p.userId === holderId);
      if (stillMissing && floorStateRef.current.pointerHolderId === holderId) {
        const reclaimed: PointerFloorState = {
          ...floorStateRef.current,
          pointerHolderId: effectiveLocalId,
          pointerHolderName: effectiveLocalName,
          updatedAt: Date.now(),
        };
        void broadcastFloorState(reclaimed, effectiveLocalId);
        onPointerChanged?.(effectiveLocalId, effectiveLocalName);
        toast({
          title: "Pointer returned to Host",
          description: "The previous speaker disconnected, so floor control returned to you.",
        });
      }
    }, 4000);

    return () => window.clearTimeout(timer);
  }, [
    broadcastFloorState,
    call,
    canOverrideAuthority,
    effectiveLocalId,
    effectiveLocalName,
    floorState.pointerHolderId,
    onPointerChanged,
    participants,
  ]);

  const isLocalPointerHolder = Boolean(
    effectiveLocalId && floorState.pointerHolderId === effectiveLocalId
  );

  const isLocalGuestSpeaker = Boolean(
    effectiveLocalId && floorState.allowedMicUserIds.includes(effectiveLocalId)
  );

  const canLocalSpeak = Boolean(
    isLocalPointerHolder || isLocalGuestSpeaker || floorState.openFloor
  );

  const canManageFloor = Boolean(isLocalPointerHolder || canOverrideAuthority);

  // Automatic Microphone Lock Enforcement: mute non-permitted listeners immediately
  useEffect(() => {
    if (!call || !effectiveLocalId) return;
    if (!canLocalSpeak && !isMute) {
      void call.microphone.disable().catch(() => undefined);
    }
  }, [call, canLocalSpeak, effectiveLocalId, isMute]);

  // Resolve display name of current Pointer holder from live participants if available
  const resolvedPointerHolderName = useMemo(() => {
    if (!floorState.pointerHolderId) return "Unassigned";
    const liveMatch = participants.find((p) => p.userId === floorState.pointerHolderId);
    return (
      liveMatch?.name ||
      floorState.pointerHolderName ||
      (floorState.pointerHolderId === hostUserId ? hostUserName : null) ||
      "Speaker"
    );
  }, [
    floorState.pointerHolderId,
    floorState.pointerHolderName,
    hostUserId,
    hostUserName,
    participants,
  ]);

  const isHandRaised = useMemo(
    () => floorState.handRaiseQueue.some((entry) => entry.userId === effectiveLocalId),
    [effectiveLocalId, floorState.handRaiseQueue]
  );

  const passPointer = useCallback(
    async (targetUserId: string, targetUserName: string) => {
      if (!canManageFloor || !targetUserId) return;
      const nextState: PointerFloorState = {
        ...floorStateRef.current,
        pointerHolderId: targetUserId,
        pointerHolderName: targetUserName,
        // Passing the pointer clears target's hand raise and removes previous guest-only entry
        allowedMicUserIds: floorStateRef.current.allowedMicUserIds.filter(
          (id) => id !== targetUserId
        ),
        handRaiseQueue: floorStateRef.current.handRaiseQueue.filter(
          (item) => item.userId !== targetUserId
        ),
        updatedAt: Date.now(),
      };
      await broadcastFloorState(nextState, effectiveLocalId);
      onPointerChanged?.(targetUserId, targetUserName);

      // If strict floor mode is active and we passed the pointer away, mute our own mic cleanly
      if (targetUserId !== effectiveLocalId && !nextState.openFloor) {
        await call?.microphone.disable().catch(() => undefined);
      }

      toast({
        description:
          targetUserId === effectiveLocalId
            ? "You now hold the Pointer and Smart Board."
            : `Passed the Pointer to ${targetUserName}.`,
      });
    },
    [broadcastFloorState, call, canManageFloor, effectiveLocalId, onPointerChanged]
  );

  const reclaimPointer = useCallback(async () => {
    if (!canOverrideAuthority || !effectiveLocalId) return;
    await passPointer(effectiveLocalId, effectiveLocalName);
  }, [canOverrideAuthority, effectiveLocalId, effectiveLocalName, passPointer]);

  const toggleGuestMic = useCallback(
    async (targetUserId: string, targetUserName?: string) => {
      if (!canManageFloor || !targetUserId) return;
      const currentAllowed = floorStateRef.current.allowedMicUserIds;
      const alreadyAllowed = currentAllowed.includes(targetUserId);
      const nextAllowed = alreadyAllowed
        ? currentAllowed.filter((id) => id !== targetUserId)
        : [...currentAllowed, targetUserId];

      const nextState: PointerFloorState = {
        ...floorStateRef.current,
        allowedMicUserIds: nextAllowed,
        handRaiseQueue: alreadyAllowed
          ? floorStateRef.current.handRaiseQueue
          : floorStateRef.current.handRaiseQueue.filter((h) => h.userId !== targetUserId),
        updatedAt: Date.now(),
      };
      await broadcastFloorState(nextState, effectiveLocalId);
      toast({
        description: alreadyAllowed
          ? `Muted ${targetUserName || "participant"}'s guest mic.`
          : `Allowed ${targetUserName || "participant"} to speak.`,
      });
    },
    [broadcastFloorState, canManageFloor, effectiveLocalId]
  );

  const toggleOpenFloor = useCallback(async () => {
    if (!canManageFloor) return;
    const nextOpen = !floorStateRef.current.openFloor;
    const nextState: PointerFloorState = {
      ...floorStateRef.current,
      openFloor: nextOpen,
      handRaiseQueue: nextOpen ? [] : floorStateRef.current.handRaiseQueue,
      updatedAt: Date.now(),
    };
    await broadcastFloorState(nextState, effectiveLocalId);
    toast({
      description: nextOpen
        ? "Open Floor active — everyone can unmute their microphone."
        : "Strict Pointer mode — only the Pointer holder and approved guests can speak.",
    });
  }, [broadcastFloorState, canManageFloor, effectiveLocalId]);

  const muteAllListeners = useCallback(async () => {
    if (!canManageFloor) return;
    const nextState: PointerFloorState = {
      ...floorStateRef.current,
      openFloor: false,
      allowedMicUserIds: [],
      updatedAt: Date.now(),
    };
    await broadcastFloorState(nextState, effectiveLocalId);
    toast({ description: "All listener microphones locked to Pointer holder only." });
  }, [broadcastFloorState, canManageFloor, effectiveLocalId]);

  const toggleHandRaise = useCallback(async () => {
    if (!call || !effectiveLocalId) return;
    const nextRaised = !isHandRaised;

    // Optimistic local state update
    setFloorState((prev) => {
      const withoutMe = prev.handRaiseQueue.filter((h) => h.userId !== effectiveLocalId);
      const nextQueue = nextRaised
        ? [
            ...withoutMe,
            { userId: effectiveLocalId, name: effectiveLocalName, requestedAt: Date.now() },
          ]
        : withoutMe;
      const nextState = {
        ...prev,
        handRaiseQueue: nextQueue,
        updatedAt: Date.now(),
      };
      floorStateRef.current = nextState;
      return nextState;
    });

    try {
      await call.sendCustomEvent({
        type: "confo.hand_raise_toggle",
        userId: effectiveLocalId,
        userName: effectiveLocalName,
        raised: nextRaised,
      });
    } catch {
      // Ignore transient signaling error
    }

    toast({
      description: nextRaised
        ? "Requested the Pointer / microphone from the speaker."
        : "Lowered your hand.",
    });
  }, [call, effectiveLocalId, effectiveLocalName, isHandRaised]);

  const toggleLocalMicrophone = useCallback(async () => {
    if (!call) return;
    if (!canLocalSpeak) {
      await toggleHandRaise();
      return;
    }
    try {
      if (isMute) {
        await call.microphone.enable();
      } else {
        await call.microphone.disable();
      }
    } catch {
      toast({
        title: "Microphone unavailable",
        description: "Check browser microphone permissions or Device Settings.",
      });
    }
  }, [call, canLocalSpeak, isMute, toggleHandRaise]);

  const updateLiveScreenPlacement = useCallback(
    async (placement: LiveScreenCardPlacement) => {
      if (!canManageFloor) return;
      const nextState: PointerFloorState = {
        ...floorStateRef.current,
        liveScreenPlacement: placement,
        updatedAt: Date.now(),
      };
      await broadcastFloorState(nextState, effectiveLocalId);
    },
    [broadcastFloorState, canManageFloor, effectiveLocalId]
  );

  const canParticipantSpeak = useCallback(
    (userId?: string) => {
      if (!userId) return false;
      return (
        floorState.openFloor ||
        floorState.pointerHolderId === userId ||
        floorState.allowedMicUserIds.includes(userId)
      );
    },
    [floorState.allowedMicUserIds, floorState.openFloor, floorState.pointerHolderId]
  );

  return {
    floorState,
    pointerHolderId: floorState.pointerHolderId,
    pointerHolderName: resolvedPointerHolderName,
    isLocalPointerHolder,
    isLocalGuestSpeaker,
    canLocalSpeak,
    canManageFloor,
    canOverrideAuthority,
    isHandRaised,
    isMicMuted: isMute,
    passPointer,
    reclaimPointer,
    toggleGuestMic,
    toggleOpenFloor,
    muteAllListeners,
    toggleHandRaise,
    toggleLocalMicrophone,
    updateLiveScreenPlacement,
    canParticipantSpeak,
  };
}
