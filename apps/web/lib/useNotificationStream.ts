"use client";
import { useEffect } from "react";
import { API } from "./api";

/**
 * Subscribes to the server-sent notification stream.
 *
 * `EventSource` reconnects by itself, so the only failure we handle is a stream
 * that stays down: after three consecutive errors we also poll on a bounded
 * interval (the stream keeps trying). `onOpen` stops polling again, so a
 * recovered stream never leaves a duplicate poller behind. When EventSource is
 * unavailable entirely, polling is the only transport.
 */
export function useNotificationStream(onEvent: () => void, pollMs = 30000) {
  useEffect(() => {
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let failures = 0;
    const startPolling = () => { if (!poll) poll = setInterval(onEvent, pollMs); };
    const stopPolling = () => { if (poll) { clearInterval(poll); poll = null; } };

    if (typeof window === "undefined" || typeof EventSource === "undefined") {
      startPolling();
      return stopPolling;
    }
    es = new EventSource(API + "/notifications/stream", { withCredentials: true });
    es.addEventListener("notification", () => onEvent());
    es.onopen = () => { failures = 0; stopPolling(); };
    es.onerror = () => { failures += 1; if (failures >= 3) startPolling(); };
    return () => { es?.close(); stopPolling(); };
  }, [onEvent, pollMs]);
}
