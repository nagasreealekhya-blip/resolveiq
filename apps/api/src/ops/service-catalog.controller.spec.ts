import { ServiceCatalogController } from "./service-catalog.controller";

const perms = (method: keyof ServiceCatalogController) => Reflect.getMetadata("permissions", (ServiceCatalogController.prototype as any)[method]);

describe("ServiceCatalogController authorization metadata", () => {
  it("requires catalog:manage for mutations", () => {
    expect(perms("create")).toEqual(["catalog:manage"]);
    expect(perms("update")).toEqual(["catalog:manage"]);
    expect(perms("remove")).toEqual(["catalog:manage"]);
  });
  it("allows read or manage for listing and detail", () => {
    expect(perms("list")).toEqual(["catalog:read", "catalog:manage"]);
    expect(perms("get")).toEqual(["catalog:read", "catalog:manage"]);
  });
});
