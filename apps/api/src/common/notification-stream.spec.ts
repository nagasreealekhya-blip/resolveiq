import { firstValueFrom, take } from "rxjs";
import { NotificationService } from "./helpers";
import { NotificationStream, RedisNotificationPubSub } from "./notification-stream";

/**
 * SSE fan-out: events go only to their owner, disconnects clean up, and a
 * publish with nobody listening is a no-op (never a throw into the caller).
 */
describe("NotificationStream", () => {
  it("delivers an event only to the addressed user", async () => {
    const s = new NotificationStream();
    const a = s.subscribe("u1").subscribe();
    const b = s.subscribe("u2").subscribe();
    const received: any[] = [];
    s.subscribe("u1").pipe(take(1)).subscribe(e => received.push(e));
    s.publish("u1", { type: "notification", data: { id: "n1" } });
    s.publish("u2", { type: "notification", data: { id: "n2" } });
    expect(received).toEqual([{ type: "notification", data: { id: "n1" } }]);
    a.unsubscribe(); b.unsubscribe();
  });

  it("tracks connections per user and removes the channel on unsubscribe", () => {
    const s = new NotificationStream();
    const sub = s.subscribe("u1").subscribe();
    expect(s.connectionCount("u1")).toBe(1);
    expect(s.connectionCount()).toBe(1);
    sub.unsubscribe();
    expect(s.connectionCount("u1")).toBe(0);
    expect(s.connectionCount()).toBe(0);
  });

  it("is a no-op when nobody is listening", () => {
    const s = new NotificationStream();
    expect(() => s.publish("nobody", { type: "notification", data: {} })).not.toThrow();
  });

  it("emits a keep-alive ping on an idle stream", async () => {
    jest.useFakeTimers();
    try {
      const s = new NotificationStream();
      const ping = firstValueFrom(s.subscribe("u1").pipe(take(1)));
      jest.advanceTimersByTime(25000);
      await expect(ping).resolves.toEqual({ type: "ping", data: {} });
    } finally {
      jest.useRealTimers();
    }
  });

  it("completes every subscriber on shutdown", () => {
    const s = new NotificationStream();
    const done = jest.fn();
    s.subscribe("u1").subscribe({ complete: done });
    s.onModuleDestroy();
    expect(done).toHaveBeenCalled();
    expect(s.connectionCount()).toBe(0);
  });

  it("forwards published events to an attached cross-instance bridge without blocking local delivery", async () => {
    const s = new NotificationStream();
    const received: any[] = [];
    s.subscribe("u1").pipe(take(1)).subscribe(e => received.push(e));
    const bridge = { publish: jest.fn(async () => undefined), close: jest.fn(async () => undefined) };
    (s as any).bridge = bridge;
    s.publish("u1", { type: "notification", data: { id: "n1" } });
    expect(received).toEqual([{ type: "notification", data: { id: "n1" } }]);
    expect(bridge.publish).toHaveBeenCalledWith("u1", { type: "notification", data: { id: "n1" } });
    s.onModuleDestroy();
    expect(bridge.close).toHaveBeenCalled();
  });

  it("keeps local delivery working when the bridge publish rejects", async () => {
    const s = new NotificationStream();
    const received: any[] = [];
    s.subscribe("u1").pipe(take(1)).subscribe(e => received.push(e));
    const bridge = { publish: jest.fn(async () => { throw new Error("redis down"); }), close: jest.fn(async () => undefined) };
    (s as any).bridge = bridge;
    expect(() => s.publish("u1", { type: "notification", data: { id: "n1" } })).not.toThrow();
    expect(received).toHaveLength(1);
    await Promise.resolve(); // let the rejected bridge promise be observed by the catch handler
    s.onModuleDestroy();
  });
});

function fakePubSubClient(over: any = {}) {
  const listeners = new Map<string, (...args: any[]) => void>();
  return {
    publish: jest.fn(async () => 1),
    subscribe: jest.fn(async () => 1),
    on: jest.fn((event: string, listener: (...args: any[]) => void) => { listeners.set(event, listener); }),
    quit: jest.fn(async () => "OK"),
    disconnect: jest.fn(),
    status: "ready",
    emit: (event: string, ...args: any[]) => listeners.get(event)?.(...args),
    ...over,
  };
}

describe("RedisNotificationPubSub", () => {
  const quietLogger: any = { warn: jest.fn() };
  const channel = RedisNotificationPubSub.CHANNEL;

  it("subscribes once and delivers only remote events for the addressed user", async () => {
    const publisher = fakePubSubClient();
    const subscriber = fakePubSubClient();
    const onRemote = jest.fn();
    const bridge = new RedisNotificationPubSub(publisher, subscriber, "self", channel, quietLogger);
    await bridge.start(onRemote);
    expect(subscriber.subscribe).toHaveBeenCalledWith(channel);
    expect(subscriber.subscribe).toHaveBeenCalledTimes(1);

    subscriber.emit("message", channel, JSON.stringify({ origin: "other", userId: "u1", event: { type: "notification", data: { id: "n1" } } }));
    expect(onRemote).toHaveBeenCalledWith("u1", { type: "notification", data: { id: "n1" } });

    // Own events were already delivered locally; never deliver them twice.
    subscriber.emit("message", channel, JSON.stringify({ origin: "self", userId: "u1", event: { type: "notification", data: { id: "n2" } } }));
    expect(onRemote).toHaveBeenCalledTimes(1);

    // Wrong channel, malformed JSON and malformed envelopes are ignored.
    subscriber.emit("message", "another-channel", JSON.stringify({ origin: "other", userId: "u1", event: { type: "notification", data: {} } }));
    subscriber.emit("message", channel, "not json");
    subscriber.emit("message", channel, JSON.stringify({ origin: "other", userId: "", event: { type: "notification", data: {} } }));
    subscriber.emit("message", channel, JSON.stringify({ origin: "other", userId: "u1", event: { type: "notification", data: [] } }));
    subscriber.emit("message", channel, JSON.stringify({ origin: "other", userId: "u1", event: { type: 5, data: {} } }));
    expect(onRemote).toHaveBeenCalledTimes(1);

    // Starting again must not register a second message listener.
    await bridge.start(onRemote);
    expect(subscriber.subscribe).toHaveBeenCalledTimes(1);
  });

  it("publishes an origin-tagged envelope to the shared channel", async () => {
    const publisher = fakePubSubClient();
    const subscriber = fakePubSubClient();
    const bridge = new RedisNotificationPubSub(publisher, subscriber, "instance-a", channel, quietLogger);
    const event = { type: "notification", data: { id: "n1", title: "Assigned" } };
    await bridge.publish("u1", event);
    expect(publisher.publish).toHaveBeenCalledTimes(1);
    const [sentChannel, raw] = publisher.publish.mock.calls[0];
    expect(sentChannel).toBe(channel);
    expect(JSON.parse(raw)).toEqual({ origin: "instance-a", userId: "u1", event });
  });

  it("closes healthy clients gracefully and disconnects clients that are not ready", async () => {
    const publisher = fakePubSubClient();
    const subscriber = fakePubSubClient({ status: "reconnecting" });
    const bridge = new RedisNotificationPubSub(publisher, subscriber, "self", channel, quietLogger);
    await bridge.close();
    expect(publisher.quit).toHaveBeenCalledTimes(1);
    expect(subscriber.quit).not.toHaveBeenCalled();
    expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
  });

  it("falls back to disconnect when a graceful quit fails", async () => {
    const publisher = fakePubSubClient({ quit: jest.fn(async () => { throw new Error("closed"); }) });
    const subscriber = fakePubSubClient();
    const bridge = new RedisNotificationPubSub(publisher, subscriber, "self", channel, quietLogger);
    await bridge.close();
    expect(publisher.disconnect).toHaveBeenCalledTimes(1);
    expect(subscriber.quit).toHaveBeenCalledTimes(1);
  });
});

describe("NotificationService publishing to the stream", () => {
  const row = { id: "n1", createdAt: new Date(0) };
  const db: any = {
    notificationPreference: { findUnique: jest.fn(async () => null) },
    notification: { create: jest.fn(async ({ data }: any) => ({ ...row, ...data })) },
    user: { findUnique: jest.fn(async () => null) },
  };
  const email: any = { sendTemplate: jest.fn(async () => ({})) };

  it("publishes a created notification to its owner", async () => {
    const stream: any = { publish: jest.fn() };
    const svc = new NotificationService(db, email, stream);
    await svc.create("u1", "INCIDENT_ASSIGNED", "Assigned", "body", "/incidents/1");
    expect(stream.publish).toHaveBeenCalledWith("u1", { type: "notification", data: expect.objectContaining({ id: "n1", type: "INCIDENT_ASSIGNED", title: "Assigned", link: "/incidents/1" }) });
  });

  it("does not publish inside a caller transaction (the row may still roll back)", async () => {
    const stream: any = { publish: jest.fn() };
    const svc = new NotificationService(db, email, stream);
    const tx = { ...db };
    await svc.create("u1", "SLA_BREACH", "Breached", undefined, undefined, undefined, tx);
    expect(stream.publish).not.toHaveBeenCalled();
  });

  it("does not publish when the user disabled in-app notifications", async () => {
    const stream: any = { publish: jest.fn() };
    const quietDb = { ...db, notificationPreference: { findUnique: jest.fn(async () => ({ inApp: false, email: false })) } };
    const svc = new NotificationService(quietDb as any, email, stream);
    await svc.create("u1", "X", "T");
    expect(stream.publish).not.toHaveBeenCalled();
  });
});
