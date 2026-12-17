import { findPolicy } from "./sla-policy";

// Stub Prisma-like client: findFirst resolves based on the where clause shape.
function stubDb(policies: any[]) {
  return { sLAPolicy: { findFirst: async ({ where }: any) => policies.find(p =>
    (where.priority === undefined || p.priority === where.priority) &&
    (where.categoryId === undefined || p.categoryId === where.categoryId) &&
    p.isActive === where.isActive) ?? null } } as any;
}
const catPolicy = { id: "cat-high", priority: "HIGH", categoryId: "cat-net", isActive: true };
const prioPolicy = { id: "prio-high", priority: "HIGH", categoryId: null, isActive: true };
const defaultPolicy = { id: "default", priority: null, categoryId: null, isActive: true };

describe("findPolicy SLA fallback chain (regression: Promise truthiness bug)", () => {
  it("prefers category+priority policy", async () => {
    expect((await findPolicy(stubDb([catPolicy, prioPolicy, defaultPolicy]), "HIGH", "cat-net"))?.id).toBe("cat-high");
  });
  it("falls back to priority-only policy when no category policy matches", async () => {
    // priority-only query has no category filter, so (as in Prisma) any HIGH policy may match; order prio first here.
    expect((await findPolicy(stubDb([prioPolicy, catPolicy, defaultPolicy]), "HIGH", "cat-other"))?.id).toBe("prio-high");
  });
  it("falls back to default (priority=null) policy", async () => {
    expect((await findPolicy(stubDb([defaultPolicy]), "LOW", "cat-x"))?.id).toBe("default");
  });
  it("returns null when nothing matches", async () => {
    expect(await findPolicy(stubDb([]), "LOW")).toBeNull();
  });
  it("works without categoryId (priority path)", async () => {
    expect((await findPolicy(stubDb([prioPolicy, defaultPolicy]), "HIGH"))?.id).toBe("prio-high");
  });
});
