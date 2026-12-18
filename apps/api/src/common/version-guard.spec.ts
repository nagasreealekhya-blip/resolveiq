import { ConflictException } from "@nestjs/common";
import { versionWhere, conflictOrThrow } from "./helpers";

/**
 * Optimistic-concurrency primitives (10/10 Phase 2). The guard is proven
 * end-to-end in the incidents/assets/risks service specs (where clause +
 * increment + P2025 -> 409); this suite pins the helper contract itself.
 */
describe("versionWhere", () => {
  it("guards when the row carries a version", () => {
    expect(versionWhere({ version: 3 })).toEqual({ version: 3 });
    expect(versionWhere({ version: 0 })).toEqual({ version: 0 });
  });
  it("omits the guard for version-less rows (pre-migration/mocks) and nullish rows", () => {
    expect(versionWhere({})).toEqual({});
    expect(versionWhere(null)).toEqual({});
    expect(versionWhere(undefined)).toEqual({});
  });
});

describe("conflictOrThrow", () => {
  it("maps Prisma P2025 (guarded update lost the race) to 409 Conflict", () => {
    let caught: any;
    try { conflictOrThrow({ code: "P2025", message: "Record to update not found." }); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(ConflictException);
    expect(caught.getStatus()).toBe(409);
    expect(caught.message).toMatch(/modified concurrently/);
  });
  it("rethrows any other error untouched", () => {
    const boom = new Error("db down");
    expect(() => conflictOrThrow(boom)).toThrow(boom);
    const other = { code: "P2002" };
    let caught: any;
    try { conflictOrThrow(other); } catch (e) { caught = e; }
    expect(caught).toBe(other);
  });
});
