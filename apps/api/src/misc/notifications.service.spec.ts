import { lastValueFrom, of } from "rxjs";
import { NotificationsService } from "./notifications.service";

/**
 * Notification preferences: findUnique returns a Promise (always truthy), so the
 * default must be applied to the awaited result, not the query object.
 */
const u: any = { sub: "emp1" };

function setup(preference: any) {
  const db: any = { notificationPreference: { findUnique: jest.fn(async () => preference) } };
  return { s: new NotificationsService(db), db };
}

describe("NotificationsService preferences", () => {
  it("returns the stored preference when one exists", async () => {
    const stored = { userId: "emp1", inApp: false, email: true, preferences: { digest: "weekly" } };
    const { s, db } = setup(stored);
    await expect(s.preferences(u)).resolves.toEqual(stored);
    expect(db.notificationPreference.findUnique).toHaveBeenCalledWith({ where: { userId: "emp1" } });
  });

  it("falls back to in-app defaults when no preference row exists", async () => {
    const { s } = setup(null);
    await expect(s.preferences(u)).resolves.toEqual({ userId: "emp1", inApp: true, email: false });
  });
});

function setupCrud() {
  const db: any = {
    notification: {
      findMany: jest.fn(async () => [{ id: "n1" }, { id: "n2" }]),
      count: jest.fn(async () => 2),
      updateMany: jest.fn(async () => ({ count: 1 })),
      deleteMany: jest.fn(async () => ({ count: 1 })),
    },
    notificationPreference: {
      findUnique: jest.fn(async () => null),
      upsert: jest.fn(async ({ create }: any) => ({ id: "pref1", ...create })),
    },
  };
  return { s: new NotificationsService(db), db };
}

describe("NotificationsService reads/writes", () => {
  it("lists only the caller's notifications, newest first, paginated, with unread count", async () => {
    const { s, db } = setupCrud();
    const out: any = await s.list({}, u);
    expect(db.notification.findMany.mock.calls[0][0]).toMatchObject({ where: { userId: "emp1" }, skip: 0, take: 20, orderBy: { createdAt: "desc" } });
    expect(out.meta).toMatchObject({ total: 2, page: 1, limit: 20 });
    expect(out.data).toHaveLength(2);
    expect(out.unread).toBe(2);
  });

  it("filters to unread only and honours page/limit", async () => {
    const { s, db } = setupCrud();
    await s.list({ unread: "true", page: "2", limit: "5" }, u);
    expect(db.notification.findMany.mock.calls[0][0]).toMatchObject({ where: { userId: "emp1", isRead: false }, skip: 5, take: 5 });
  });

  it("counts unread notifications for the caller", async () => {
    const { s, db } = setupCrud();
    await expect(s.unreadCount(u)).resolves.toEqual({ unread: 2 });
    expect(db.notification.count).toHaveBeenCalledWith({ where: { userId: "emp1", isRead: false } });
  });

  it("marks one notification read, scoped to its owner", async () => {
    const { s, db } = setupCrud();
    await expect(s.markRead("n1", u)).resolves.toEqual({ count: 1 });
    const arg = db.notification.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "n1", userId: "emp1" });
    expect(arg.data).toMatchObject({ isRead: true });
    expect(arg.data.readAt).toBeInstanceOf(Date);
  });

  it("marks all unread notifications read", async () => {
    const { s, db } = setupCrud();
    await expect(s.markAllRead(u)).resolves.toEqual({ success: true });
    const arg = db.notification.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ userId: "emp1", isRead: false });
  });

  it("upserts preferences with explicit values", async () => {
    const { s, db } = setupCrud();
    await s.updatePreferences({ inApp: true, email: true, preferences: { digest: "daily" } } as any, u);
    const arg = db.notificationPreference.upsert.mock.calls[0][0];
    expect(arg.where).toEqual({ userId: "emp1" });
    expect(arg.update).toEqual({ inApp: true, email: true, preferences: { digest: "daily" } });
    expect(arg.create).toEqual({ userId: "emp1", inApp: true, email: true, preferences: { digest: "daily" } });
  });

  it("defaults inApp=true and email=false when creating without values", async () => {
    const { s, db } = setupCrud();
    await s.updatePreferences({} as any, u);
    const arg = db.notificationPreference.upsert.mock.calls[0][0];
    expect(arg.create).toMatchObject({ inApp: true, email: false });
  });

  it("removes a notification scoped to its owner", async () => {
    const { s, db } = setupCrud();
    await expect(s.remove("n1", u)).resolves.toEqual({ success: true });
    expect(db.notification.deleteMany).toHaveBeenCalledWith({ where: { id: "n1", userId: "emp1" } });
  });
});

describe("NotificationsService SSE stream", () => {
  it("subscribes the caller to the fan-out", () => {
    const events = of({ type: "notification", data: { id: "n1" } });
    const stream: any = { subscribe: jest.fn(() => events) };
    const s = new NotificationsService({} as any, stream);
    expect(s.stream(u)).toBe(events);
    expect(stream.subscribe).toHaveBeenCalledWith("emp1");
  });

  it("completes immediately when no stream provider is available", async () => {
    const s = new NotificationsService({} as any);
    await expect(lastValueFrom(s.stream(u), { defaultValue: null })).resolves.toBeNull();
  });
});
