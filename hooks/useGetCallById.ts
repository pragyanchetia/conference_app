import { useCallback, useEffect, useState } from "react";
import { Call, useStreamVideoClient } from "@stream-io/video-react-sdk";

export const useGetCallById = (id: string | string[]) => {
  const [call, setCall] = useState<Call>();
  const [isCallLoading, setIsCallLoading] = useState(true);
  const [callError, setCallError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const videoClient = useStreamVideoClient();
  const callId = Array.isArray(id) ? id[0] : id;

  const reloadCall = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!videoClient || !callId) {
      if (!callId) {
        setCall(undefined);
        setCallError(null);
      }
      setIsCallLoading(Boolean(callId));
      return;
    }

    const loadCall = async () => {
      setIsCallLoading(true);
      setCallError(null);
      const nextCall = videoClient.call("default", callId);

      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await nextCall.get();
          if (!cancelled) {
            setCall(nextCall);
            setCallError(null);
          }
          return;
        } catch (error: any) {
          const status = error?.status ?? error?.statusCode;
          const message = String(error?.message ?? "");
          const isPermanent =
            status === 401 ||
            status === 403 ||
            status === 404 ||
            /blocked|forbidden|permission|not found/i.test(message);

          if (attempt < 2 && !isPermanent) {
            await new Promise((r) => setTimeout(r, 300));
            continue;
          }

          if (!cancelled) {
            setCall(undefined);
            setCallError(
              status === 403 || /blocked|forbidden/i.test(message)
                ? "Your access to this meeting was revoked."
                : status === 404
                ? "This meeting could not be found on the video server."
                : "Could not reach the video server. Please check your internet connection and retry."
            );
          }
        }
      }
    };

    void loadCall().finally(() => {
      if (!cancelled) setIsCallLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [videoClient, callId, reloadNonce]);

  return { call, isCallLoading, callError, reloadCall };
};
