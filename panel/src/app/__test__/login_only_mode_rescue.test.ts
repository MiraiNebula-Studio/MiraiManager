import { beforeEach, describe, expect, it, vi } from "vitest";
import type Koa from "koa";

// Drive the real /auth/login route under ssoOnlyMode: the super administrator
// keeps a rescue credential path while every other account is refused with
// the policy message (no enumeration signal).
const systemConfigState: any = { ssoEnabled: true, ssoOnlyMode: true, totpDriftToleranceSteps: 0 };
vi.mock("../setting", () => ({ systemConfig: systemConfigState }));

const loginImpl = vi.hoisted(() => vi.fn());
vi.mock("../service/passport_service", () => ({
  login: loginImpl,
  check: vi.fn(() => false),
  checkBanIp: vi.fn(() => true),
  getUserFromCtx: vi.fn(() => null),
  logout: vi.fn()
}));
vi.mock("../service/permission_service", () => ({
  isSuperAdmin: vi.fn((u: any) => Number(u?.permission) >= 100 || u?.permissionPoints?.includes("*"))
}));
const userObjects = vi.hoisted(() => new Map<string, any>());
vi.mock("../service/user_service", () => ({
  default: {
    objects: userObjects,
    getUserByUserName: vi.fn((name: string) => {
      for (const u of userObjects.values()) if (u.userName === name) return u;
      return null;
    }),
    checkUser: vi.fn(() => undefined)
  },
  TwoFactorError: class TwoFactorError extends Error {}
}));
vi.mock("../service/operation_logger", () => ({
  operationLogger: { info: vi.fn(), warning: vi.fn() }
}));
vi.mock("../service/log", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  fileLogger: { info: vi.fn() }
}));
vi.mock("../common/storage/sys_storage", () => ({ default: { getStorage: () => ({}) } }));

async function driveLogin(username: string, password: string) {
  const loginRouter = (await import("../routers/login_router")).default;
  const ctx = {
    status: 200,
    body: undefined,
    session: {},
    query: {},
    url: "/auth/login",
    path: "/auth/login",
    method: "POST",
    ip: "127.0.0.1",
    header: {},
    request: { header: {}, body: { username, password, code: "" } }
  } as unknown as Koa.ParameterizedContext;
  const layers = (loginRouter as any).stack as Array<any>;
  for (const layer of layers) {
    if (!layer.methods?.includes("POST")) continue;
    if (layer.match("/auth/login")) {
      for (const mw of layer.stack) await mw(ctx, async () => {});
      break;
    }
  }
  return ctx;
}

describe("POST /auth/login under ssoOnlyMode — super administrator rescue path", () => {
  beforeEach(() => {
    userObjects.clear();
    loginImpl.mockReset();
    systemConfigState.ssoEnabled = true;
    systemConfigState.ssoOnlyMode = true;
  });

  const seed = (name: string, permission: number, points?: string[]) => {
    const u: any = { uuid: "u-" + name, userName: name, permission, permissionPoints: points };
    userObjects.set(u.uuid, u);
    return u;
  };

  it("super administrator bypasses the onlyMode refusal and reaches login()", async () => {
    seed("rootadmin", 100, ["*"]);
    loginImpl.mockReturnValue("Logined");
    const ctx = await driveLogin("rootadmin", "pw");
    expect(loginImpl).toHaveBeenCalledTimes(1);
    expect(ctx.body).toBe("Logined");
  });

  it("non-super account is refused with the policy message without calling login()", async () => {
    seed("plainadmin", 10);
    const ctx = await driveLogin("plainadmin", "pw");
    expect(loginImpl).not.toHaveBeenCalled();
    expect(String((ctx.body as any)?.message)).toContain("super administrator");
  });

  it("unknown username is refused the same way (no enumeration signal)", async () => {
    const ctx = await driveLogin("ghost", "pw");
    expect(loginImpl).not.toHaveBeenCalled();
    expect(String((ctx.body as any)?.message)).toContain("super administrator");
  });

  it("onlyMode off keeps the legacy flow for everyone", async () => {
    systemConfigState.ssoOnlyMode = false;
    seed("plainadmin", 10);
    loginImpl.mockReturnValue("Logined");
    const ctx = await driveLogin("plainadmin", "pw");
    expect(loginImpl).toHaveBeenCalledTimes(1);
    expect(ctx.body).toBe("Logined");
  });
});
