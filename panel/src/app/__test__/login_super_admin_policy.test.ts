import { beforeEach, describe, expect, it, vi } from "vitest";
import type Koa from "koa";
import { TwoFactorError } from "../service/user_service";

// Drive the real /auth/login route: the route itself has no policy branch of
// its own anymore — the refusal lives in passport_service.login (proven in
// login_super_only.test.ts). These tests verify the route passes the
// super administrator through and converts the NEED_SET_PASSWORD marker.
const systemConfigState: any = { ssoEnabled: true, totpDriftToleranceSteps: 0 };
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

describe("POST /auth/login — route passthrough under the credential policy", () => {
  beforeEach(() => {
    userObjects.clear();
    loginImpl.mockReset();
  });

  const seed = (name: string, permission: number, points?: string[]) => {
    const u: any = { uuid: "u-" + name, userName: name, permission, permissionPoints: points };
    userObjects.set(u.uuid, u);
    return u;
  };

  it("super administrator reaches login()", async () => {
    seed("rootadmin", 100, ["*"]);
    loginImpl.mockReturnValue("Logined");
    const ctx = await driveLogin("rootadmin", "pw");
    expect(loginImpl).toHaveBeenCalledTimes(1);
    expect(ctx.body).toBe("Logined");
  });

  it("NEED_SET_PASSWORD thrown by the service surfaces as the marker", async () => {
    seed("rootadmin", 100, ["*"]);
    loginImpl.mockImplementation(() => {
      throw new Error("NEED_SET_PASSWORD");
    });
    const ctx = await driveLogin("rootadmin", "pw");
    expect(loginImpl).toHaveBeenCalledTimes(1);
    expect(ctx.body).toBe("NEED_SET_PASSWORD");
  });

  it("NEED_2FA thrown by the service surfaces as the marker", async () => {
    seed("rootadmin", 100, ["*"]);
    loginImpl.mockImplementation(() => {
      throw new TwoFactorError("NEED_2FA");
    });
    const ctx = await driveLogin("rootadmin", "pw");
    expect(ctx.body).toBe("NEED_2FA");
  });
});
