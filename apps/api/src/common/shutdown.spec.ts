import { RetentionService } from "./retention.service";
import { SlaScheduler } from "./common.module";
import { PrismaService } from "../prisma.service";

/** Graceful shutdown: every background timer is cleared and Prisma disconnects. */
describe("graceful shutdown", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  it("retention clears its daily interval and boot timeout", () => {
    const svc = new RetentionService({} as any);
    svc.onModuleInit();
    expect(jest.getTimerCount()).toBeGreaterThanOrEqual(2);
    svc.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("SLA scheduler clears its interval", () => {
    const db: any = { incident: { findMany: jest.fn(async () => []) } };
    const s = new SlaScheduler(db, {} as any);
    s.onModuleInit();
    expect(jest.getTimerCount()).toBeGreaterThanOrEqual(1);
    s.onModuleDestroy();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("Prisma disconnects on destroy", async () => {
    const disconnect = jest.fn(async () => {});
    await PrismaService.prototype.onModuleDestroy.call({ $disconnect: disconnect });
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
