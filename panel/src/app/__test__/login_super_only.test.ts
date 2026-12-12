import { beforeEach, describe, expect, it, vi } from "vitest";

// Drive the real login() gate: a super administrator passes, a plain
// administrator and a user are refused before any password comparison.
const systemConfigMock = { totpDriftToleranceSteps: 0 };

vi.mock("../setting", () => ({ systemConfig: { totpDriftToleranceSteps: 0 } }));
vi.mock("../common/storage/sys_storage", () => ({ default: { getStorage: () => ({}) } }));

import { login } from "../service/passport_service";
import userSystem from "../service/user_service";

vi.mock("../utils/integration_test_mode", () => ({
  getUnsafeIntegrationTestModeKey: vi.fn(() => null),
  isUnsafeIntegrationTestRequest: vi.fn((apiKey: unknown) => apiKey === "it-key"),
  parseUnsafeIntegrationTestModeArg: vi.fn(() => undefined)
}));

function makeCtx(): any {
  return {
    request: { headers: { "x-forwarded-for": "1.2.3.4" }, ip: "1.2.3.4" },
    ip: "1.2.3.4",
    session: { save: () => undefined },
    body: undefined as any
  };
}

describe("login — super administrator only", () => {
  beforeEach(() => {
    userSystem.objects.clear();
    vi.spyOn(userSystem, "getUserByUserName").mockRestore?.();
  });

  const seed = (permission: number, points?: string[]) => {
    const u = userSystem.createSyncForTest?.() ?? ({} as any);
    u.uuid = "u" + permission;
    u.userName = "user" + permission;
    u.permission = permission;
    if (points) u.permissionPoints = points;
    userSystem.objects.set(u.uuid, u);
    return u;
  };

  it("super administrator can pass the gate", () => {
    seed(100, ["*"]);
    // checkUser itself would fail on the bcrypt compare; we only assert that
    // the super-only gate did NOT throw the policy refusal. Mock checkUser to
    // a sentinel success path instead.
    vi.spyOn(userSystem, "checkUser").mockImplementation(() => undefined);
    vi.spyOn(userSystem, "getUserByUserName").mockReturnValue(seed(100, ["*"]));
    expect(() => login(makeCtx(), "user100", "x")).not.toThrow(
      /TXT_CODE_login_super_only/
    );
  });

  it("plain administrator is refused by the policy gate before password check", () => {
    vi.spyOn(userSystem, "getUserByUserName").mockReturnValue(seed(10));
    const checkUserSpy = vi.spyOn(userSystem, "checkUser");
    try {
      login(makeCtx(), "user10", "whatever");
      expect.unreachable("should have thrown");
    } catch (err: any) {
      // In this suite the real i18n $t is loaded, so the localized message
      // (not the raw key) surfaces; assert the English fallback text.
      expect(err.message).toContain("Password sign-in accepts only the super administrator");
    }
    expect(checkUserSpy).not.toHaveBeenCalled();
  });

  it("regular user is refused before password check", () => {
    vi.spyOn(userSystem, "getUserByUserName").mockReturnValue(seed(1));
    const checkUserSpy = vi.spyOn(userSystem, "checkUser");
    try {
      login(makeCtx(), "user1", "whatever");
      expect.unreachable("should have thrown");
    } catch (err: any) {
      expect(err.message).toContain("Password sign-in accepts only the super administrator");
    }
    expect(checkUserSpy).not.toHaveBeenCalled();
  });

  it("unknown username still falls through to credential check", () => {
    vi.spyOn(userSystem, "getUserByUserName").mockReturnValue(null);
    const checkUserSpy = vi.spyOn(userSystem, "checkUser");
    vi.mocked(userSystem.checkUser).mockImplementation(() => {
      throw new Error("bad credentials");
    });
    expect(() => login(makeCtx(), "ghost", "x")).toThrow("bad credentials");
    expect(checkUserSpy).toHaveBeenCalled();
  });

  it("integration-test key bypasses the policy gate", () => {
    vi.spyOn(userSystem, "getUserByUserName").mockReturnValue(seed(1));
    const ctx = makeCtx();
    ctx.request.header = { "x-request-api-key": "it-key" };
    const checkUserSpy = vi.spyOn(userSystem, "checkUser");
    vi.mocked(userSystem.checkUser).mockImplementation(() => {
      throw new Error("bad credentials");
    });
    expect(() => login(ctx, "user1", "x")).toThrow("bad credentials");
    expect(checkUserSpy).toHaveBeenCalled();
  });
});
