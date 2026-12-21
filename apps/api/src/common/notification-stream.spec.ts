import { firstValueFrom, take } from "rxjs";
import { NotificationService } from "./helpers";
import { NotificationStream } from "./notification-stream";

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
