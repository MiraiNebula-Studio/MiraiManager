import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../../service/user_service", () => ({
  default: {
    getInstance: vi.fn(),
    getUserByUserName: vi.fn()
  }
}));
import userSystem from "../../service/user_service";
import {
  hasAccess,
  isHaveInstance,
  isSuperAdmin,
  isTopPermission,
  isTopPermissionByUuid
} from "../permission_service";

function makeUser(over: Partial<any> = {}): any {
  return {
    uuid: "u1",
    userName: "alice",
    permission: 1,
    instances: [],
    ...over
  };
}

describe("permission_service — point and node model", () => {
  beforeEach(() => {
    vi.mocked(userSystem.getInstance).mockReset();
  });

  describe("isSuperAdmin / isTopPermission", () => {
    it("super admin via * point", () => {
      const u = makeUser({ permissionPoints: ["*"] });
      expect(isSuperAdmin(u)).toBe(true);
      expect(isTopPermission(u)).toBe(true);
    });

    it("legacy numeric admin (>=10) is top permission but not super", () => {
      const u = makeUser({ permission: 10 });
      expect(isSuperAdmin(u)).toBe(false);
      expect(isTopPermission(u)).toBe(true);
    });

    it("permission 100 passes numeric branch too", () => {
      const u = makeUser({ permission: 100 });
      expect(isTopPermission(u)).toBe(true);
    });

    it("plain user is neither", () => {
      const u = makeUser({ permission: 1 });
      expect(isSuperAdmin(u)).toBe(false);
      expect(isTopPermission(u)).toBe(false);
    });

    it("null/undefined are rejected", () => {
      expect(isTopPermission(null)).toBe(false);
      expect(isSuperAdmin(undefined)).toBe(false);
    });
  });

  describe("hasAccess — dual-track evaluation", () => {
    it("point coverage passes what the numeric level would not", () => {
      const u = makeUser({ permission: 1, permissionPoints: ["settings:write"] });
      expect(hasAccess(u, ["settings:write"], 10)).toBe(true);
    });

    it("numeric level passes when points are absent (legacy account)", () => {
      const u = makeUser({ permission: 10 });
      expect(hasAccess(u, ["settings:write"], 10)).toBe(true);
    });

    it("numeric level passes when points exist but do not cover", () => {
      const u = makeUser({ permission: 10, permissionPoints: ["market:manage"] });
      expect(hasAccess(u, ["settings:write"], 10)).toBe(true);
    });

    it("neither track passes → denied", () => {
      const u = makeUser({ permission: 1, permissionPoints: ["market:manage"] });
      expect(hasAccess(u, ["settings:write"], 10)).toBe(false);
    });

    it("super admin short-circuits everything", () => {
      const u = makeUser({ permission: 0, permissionPoints: ["*"] });
      expect(hasAccess(u, ["user:manage", "settings:write"], 10)).toBe(true);
    });

    it("empty required points falls back to numeric only", () => {
      const u = makeUser({ permission: 1, permissionPoints: ["market:manage"] });
      expect(hasAccess(u, [], 1)).toBe(true);
      expect(hasAccess(u, [], 10)).toBe(false);
    });

    it("missing user is denied (default-deny)", () => {
      expect(hasAccess(null, ["user:manage"], 1)).toBe(false);
    });
  });

  describe("isHaveInstance — node grant branch", () => {
    it("node grant covers any instance on that node", () => {
      const u = makeUser({ allowedNodes: ["d1"] });
      expect(isHaveInstance(u, "d1", "any-instance")).toBe(true);
      expect(isHaveInstance(u, "d1", "other-instance")).toBe(true);
    });

    it("unrelated node does not pass", () => {
      const u = makeUser({ allowedNodes: ["d1"] });
      expect(isHaveInstance(u, "d2", "any-instance")).toBe(false);
    });

    it("per-instance assignment still works alongside", () => {
      const u = makeUser({
        allowedNodes: ["d1"],
        instances: [{ daemonId: "d2", instanceUuid: "i2" }]
      });
      expect(isHaveInstance(u, "d2", "i2")).toBe(true);
      expect(isHaveInstance(u, "d2", "i3")).toBe(false);
    });

    it("legacy user without allowedNodes is unaffected", () => {
      const u = makeUser({ instances: [{ daemonId: "d1", instanceUuid: "i1" }] });
      expect(isHaveInstance(u, "d1", "i1")).toBe(true);
      expect(isHaveInstance(u, "d1", "i9")).toBe(false);
    });

    it("admin passes everything (top permission)", () => {
      const u = makeUser({ permission: 10 });
      expect(isHaveInstance(u, "d9", "i9")).toBe(true);
    });
  });

  describe("isTopPermissionByUuid", () => {
    it("resolves through userSystem", () => {
      vi.mocked(userSystem.getInstance).mockReturnValue(makeUser({ permission: 10 }));
      expect(isTopPermissionByUuid("u1")).toBe(true);
      vi.mocked(userSystem.getInstance).mockReturnValue(null);
      expect(isTopPermissionByUuid("missing")).toBe(false);
    });
  });
});
