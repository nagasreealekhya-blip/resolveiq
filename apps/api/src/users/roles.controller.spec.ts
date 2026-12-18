import { RolesController } from "./roles.controller";

// Authorization regression: sensitive role administration must stay behind roles:manage.
const perms = (method: keyof RolesController) => Reflect.getMetadata("permissions", (RolesController.prototype as any)[method]);

describe("RolesController authorization metadata", () => {
  it("guards permission mutation and role deletion with roles:manage", () => {
    expect(perms("setPerms")).toEqual(["roles:manage"]);
    expect(perms("remove")).toEqual(["roles:manage"]);
    expect(perms("create")).toEqual(["roles:manage"]);
  });
  it("allows either roles:read or users:read for listing", () => {
    expect(perms("list")).toEqual(["roles:read", "users:read"]);
  });
});
