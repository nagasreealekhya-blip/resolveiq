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
