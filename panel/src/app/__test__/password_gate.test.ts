import { beforeEach, describe, expect, it, vi } from "vitest";

// Password management is super-administrator-only:
//  - PUT /auth/update (self profile) accepts a password change only from the
//    super administrator; every other account is refused before validation.
//  - PUT /auth (admin edit) refuses to set a password on an SSO-bound
//    non-super target, and refuses the whole operation for non-super callers.

const userObjects = vi.hoisted(() => new Map<string, any>());
const editSpy = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock("../setting", () => ({ systemConfig: {} }));
vi.mock("../common/storage/sys_storage", () => ({
  default: { getStorage: () => ({ store: vi.fn(async () => undefined) }) }
}));
vi.mock("../service/user_service", async () => {
  const actual = await vi.importActual<any>("../service/user_service");
  const subsystem = Object.getPrototypeOf(actual.default);
  const stub = Object.create(subsystem);
  stub.objects = userObjects;
  stub.edit = editSpy;
  stub.getInstance = (uuid: string) => userObjects.get(uuid);
  return { default: stub };
});
vi.mock("../service/permission_service", () => ({
  isSuperAdmin: (u: any) => !!u && u.permissionPoints?.includes("*")
}));
vi.mock("../service/passport_service", () => ({
  getUserFromCtx: (ctx: any) => ctx.state?.user ?? null,
  getUserUuid: (ctx: any) => ctx.state?.user?.uuid ?? null,
  isAjax: (ctx: any) => true,
  check: vi.fn(() => false),
  checkBanIp: vi.fn(() => true),
  login: vi.fn(() => "Logined"),
  logout: vi.fn(),
  getUuidByApiKey: vi.fn(() => null),
  ILLEGAL_ACCESS_KEY: "illegal"
}));
vi.mock("../service/operation_logger", () => ({
  operationLogger: { log: vi.fn(), info: vi.fn(), warning: vi.fn() },
  getOperationLoggerOperator: vi.fn(() => ({}))
}));
vi.mock("../service/instance_service", () => ({
  getInstancesByUuid: vi.fn(async () => ({}))
}));

async function driveRoute(router: any, method: string, path: string, ctx: any) {
  const layers = (router as any).stack as Array<any>;
  for (const layer of layers) {
    if (!layer.methods?.includes(method)) continue;
    // Layer paths carry the router prefix; strip it so lookups work on the
    // registered sub-path regardless of how the layer stores it.
    const layerPath = String(layer.path).replace(/^\/auth/, "");
    if (layerPath === path || layer.match(path) || layer.match("/auth" + path)) {
      for (const mw of layer.stack) await mw(ctx, async () => {});
      return;
    }
  }
  throw new Error("route not found: " + method + " " + path);
}

function makeCtx(body: any, caller?: any) {
  return {
    request: { body },
    body: undefined,
    status: 200,
    state: { user: caller ?? null },
    query: {},
    ip: "127.0.0.1",
    header: {},
    request: { body, header: {} },
    session: {}
  } as any;
}

describe("password self-management (PUT /auth/update)", () => {
  beforeEach(() => {
    userObjects.clear();
    editSpy.mockClear();
  });

  const seed = (uuid: string, name: string, points?: string[]) => {
    const u: any = {
      uuid,
      userName: name,
      permission: points ? 100 : 1,
      permissionPoints: points ?? []
    };
    userObjects.set(uuid, u);
    return u;
  };

  it("super administrator may change own password", async () => {
    seed("me", "root", ["*"]);
    const { default: router } = await import("../routers/general_user_router");
    const ctx = makeCtx({ passWord: "Sup3rPassword!", isInit: true }, userObjects.get("me"));
    await driveRoute(router, "PUT", "/update", ctx);
    expect(editSpy).toHaveBeenCalledTimes(1);
  });

  it("plain user cannot set a password at all", async () => {
    seed("u1", "alice");
    const { default: router } = await import("../routers/general_user_router");
    const ctx = makeCtx({ passWord: "Sup3rPassword!" }, userObjects.get("u1"));
    let thrown: any = null;
    try {
      await driveRoute(router, "PUT", "/update", ctx);
    } catch (err) {
      thrown = err;
    }
    const msg = String(thrown?.message ?? ctx.body?.message ?? "");
    expect(msg).toContain("super administrator");
    expect(editSpy).not.toHaveBeenCalled();
  });

  it("omitting password keeps the profile update path open for everyone", async () => {
    seed("u1", "alice");
    const { default: router } = await import("../routers/general_user_router");
    const ctx = makeCtx({ isInit: true }, userObjects.get("u1"));
    await driveRoute(router, "PUT", "/update", ctx);
    expect(editSpy).toHaveBeenCalledTimes(1);
  });
});

describe("admin password edit (PUT /auth)", () => {
  beforeEach(() => {
    userObjects.clear();
    editSpy.mockClear();
  });

  it("non-super caller cannot set any password", async () => {
    const caller: any = { uuid: "admin1", userName: "admin", permission: 10, permissionPoints: [] };
    const target: any = { uuid: "u9", userName: "bob", permission: 1, permissionPoints: [], ssoBound: true };
    userObjects.set("u9", target);
    const { default: router } = await import("../routers/user_overview_router");
    const ctx = makeCtx({ uuid: "u9", config: { passWord: "Sup3rPassword!" } }, caller);
    let thrown: any = null;
    try {
      await driveRoute(router, "PUT", "/", ctx);
    } catch (err) {
      thrown = err;
    }
    expect(String(thrown?.message ?? "")).toContain("permission points");
    expect(editSpy).not.toHaveBeenCalled();
  });

  it("super caller cannot set a password on an SSO-bound non-super account", async () => {
    const caller: any = { uuid: "root", userName: "rootadmin", permission: 100, permissionPoints: ["*"] };
    const target: any = { uuid: "u9", userName: "bob", permission: 1, permissionPoints: [], ssoBound: true };
    userObjects.set("u9", target);
    const { default: router } = await import("../routers/user_overview_router");
    const ctx = makeCtx({ uuid: "u9", config: { passWord: "Sup3rPassword!" } }, caller);
    let thrown: any = null;
    try {
      await driveRoute(router, "PUT", "/", ctx);
    } catch (err) {
      thrown = err;
    }
    expect(String(thrown?.message ?? "")).toContain("protected");
    expect(editSpy).not.toHaveBeenCalled();
  });

  it("super caller may set a password on a non-SSO local account", async () => {
    const caller: any = { uuid: "root", userName: "rootadmin", permission: 100, permissionPoints: ["*"] };
    const target: any = { uuid: "u9", userName: "bob", permission: 1, permissionPoints: [], ssoBound: false };
    userObjects.set("u9", target);
    const { default: router } = await import("../routers/user_overview_router");
    const ctx = makeCtx({ uuid: "u9", config: { passWord: "Sup3rPassword!" } }, caller);
    await driveRoute(router, "PUT", "/", ctx);
    expect(editSpy).toHaveBeenCalled();
  });
});
