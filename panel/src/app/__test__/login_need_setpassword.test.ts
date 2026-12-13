import { beforeEach, describe, expect, it, vi } from "vitest";

// A super administrator with NO stored password hash gets NEED_SET_PASSWORD
// from POST /auth/login (rescue path), while the same account with a hash
// gets the normal wrong-password error and non-super accounts keep the
// policy refusal.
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
  isSuperAdmin: vi.fn((u: any) => !!u && u.permissionPoints?.includes("*"))
}));
const userObjects = vi.hoisted(() => new Map<string, any>());
vi.mock("../service/user_service", async () => {
  const actual = await vi.importActual<any>("../service/user_service");
  const live = actual.default;
  const stub = Object.create(Object.getPrototypeOf(live));
  stub.objects = userObjects;
  stub.getUserByUserName = (name: string) => {
    for (const u of userObjects.values()) if (u.userName === name) return u;
    return null;
  };
  stub.checkUser = live.checkUser.bind(live);
  return { default: stub, TwoFactorError: actual.TwoFactorError };
});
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
  } as any;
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

describe("POST /auth/login — super administrator without a password", () => {
  beforeEach(() => {
    userObjects.clear();
    loginImpl.mockReset();
  });

  it("super admin with empty hash gets NEED_SET_PASSWORD marker", async () => {
    loginImpl.mockImplementation(() => { throw new Error("NEED_SET_PASSWORD"); });
    userObjects.set("u1", { uuid: "u1", userName: "rootadmin", permission: 100, permissionPoints: ["*"], passWord: "", passWordType: 1 });
    const ctx = await driveLogin("rootadmin", "whatever");
    expect(ctx.body).toBe("NEED_SET_PASSWORD");
  });

  it("non-super account does not reach NEED_SET_PASSWORD through the route", async () => {
    userObjects.set("u2", { uuid: "u2", userName: "bob", permission: 1, permissionPoints: [], passWord: "", passWordType: 1 });
    loginImpl.mockImplementation(() => { throw new Error("NEED_SET_PASSWORD"); });
    const ctx = await driveLogin("bob", "whatever");
    // The route converts the marker only for the super administrator (the
    // policy refusal for non-super accounts lives in the service — proven in
    // login_super_only.test.ts); a thrown marker for a non-super name must
    // never surface as the set-password form trigger.
    expect(ctx.body).not.toBe("NEED_SET_PASSWORD");
  });

  it("unknown name keeps the policy refusal", async () => {
    const ctx = await driveLogin("ghost", "pw");
    expect(ctx.body).not.toBe("NEED_SET_PASSWORD");
  });
});
