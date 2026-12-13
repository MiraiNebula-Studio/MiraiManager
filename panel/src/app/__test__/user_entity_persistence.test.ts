import { describe, expect, it } from "vitest";
import { User } from "../entity/user";
import { StorageSubsystem } from "mcsmanager-common";

// Regression: optional fields without initializers compile to no own property,
// and StorageSubsystem.defineAttr only copies keys present on the target
// instance. permissionPoints/allowedNodes were silently dropped on every
// load (and every re-store), so a reboot stripped ["*"] and node grants.
describe("User entity round-trips permissionPoints and allowedNodes", () => {
  it("a fresh User exposes both keys so defineAttr can fill them", () => {
    const u = new User();
    expect(Object.keys(u)).toContain("permissionPoints");
    expect(Object.keys(u)).toContain("allowedNodes");
    expect(u.permissionPoints).toEqual([]);
    expect(u.allowedNodes).toEqual([]);
  });

  it("defineAttr fills the declared keys from stored JSON", () => {
    const stored = { uuid: "u1", permission: 100, permissionPoints: ["*"], allowedNodes: ["node-a"] };
    const target = new User();
    (StorageSubsystem.prototype as any).defineAttr(target, stored);
    expect(target.permissionPoints).toEqual(["*"]);
    expect(target.allowedNodes).toEqual(["node-a"]);
  });
});
