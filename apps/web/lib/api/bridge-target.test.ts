import { describe, expect, it } from "vitest";
import { isBridgeAllowed } from "./bridge-target";

const base = "http://api:5005/api/v1";
const allowed = (path: string) => isBridgeAllowed(base, path.split("/"));

describe("isBridgeAllowed", () => {
  it("forwards customer routes", () => {
    expect(allowed("cattle")).toBe(true);
    expect(allowed("farms/f1/members")).toBe(true);
    expect(allowed("administrative-areas")).toBe(true);
  });

  it("refuses admin routes in any spelling the URL parser accepts", () => {
    for (const path of ["admin", "admin/farms", "Admin/farms", "cattle/../admin/farms", "cattle/%2e%2e/admin", "/admin"]) {
      expect(allowed(path), path).toBe(false);
    }
  });

  it("refuses a path that leaves the API prefix", () => {
    expect(allowed("../../metrics")).toBe(false);
  });
});
